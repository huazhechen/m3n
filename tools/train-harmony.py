"""Train the two 4/4 temporal models. See docs/PLAYBACK_AUDIO.md."""
import argparse
import bisect
import json
from pathlib import Path

import numpy as np
import pretty_midi

WIDTH = 48


def pitch(name):
    return "C D EF G A B".index(name[0]) + name.count("#") - name.count("b")


def labels(path):
    spans = [line.split() for line in path.read_text().splitlines() if line.strip()]
    starts = [float(a) for a, _, _ in spans]
    return lambda t: spans[max(0, bisect.bisect_right(starts, t) - 1)][2]


def examples(folder):
    beats = np.loadtxt(folder / "beat_midi.txt")
    downbeats = np.flatnonzero(beats[:, 2])
    if len(downbeats) < 2:
        return
    valid = set(downbeats[:-1][np.diff(downbeats) == 4])
    key = labels(folder / "key_audio.txt")
    chord = labels(folder / "chord_audio.txt")
    midi = pretty_midi.PrettyMIDI(str(folder / (folder.name + ".mid")))
    melody = next(t for t in midi.instruments if t.name.upper() == "MELODY")
    # Integrate the melody over each beat in the local relative major.
    times = beats[:, 0]
    chroma = np.zeros((len(times), 12))
    for note in melody.notes:
        a = max(0, bisect.bisect_right(times, note.start) - 1)
        for i in range(a, min(len(times)-1, bisect.bisect_left(times, note.end))):
            start, end = times[i:i+2]
            chroma[i, note.pitch % 12] += (min(note.end, end)-max(note.start, start))/(end-start)

    last = None
    seq = []
    for i in sorted(valid):
        tonic, mode = key(times[i+2]).split(":")
        base = (pitch(tonic) + (3 if mode.startswith("min") else 0)) % 12
        silent = chroma[i:i+4].sum() < .15
        if last != (i, base) or silent:
            if seq:
                yield seq
            seq = []
        last = (i+4, base)
        if silent:
            continue
        for j in [i, i+2]:
            label = chord((times[j]+times[j+2])/2)
            name = label.split(":")[0]
            root = (pitch(name)-base) % 12 if name != "N" else -1
            seq.append((np.roll(chroma[j:j+2], -base, axis=1), root, label))
    if seq:
        yield seq


def dataset(sequences):
    inputs, labels, segments = [], [], []
    for segment, seq in enumerate(sequences):
        for i, (chroma, root, chord) in enumerate(seq):
            inputs.append([*chroma.flatten(), i % 2])
            labels.append([
                root,
                int(seq[i-1][1] != root) if i else -1,
                int(chord.split(":")[-1].startswith("min")),
                int("7" in chord or "9" in chord or "11" in chord),
                int("sus" in chord),
            ])
            segments.append(segment)
    return np.array(inputs, 'f'), np.array(labels), np.array(segments)


def forward(x, segments, params, steps, rng=None):
    cache = []
    for i, step in enumerate(steps):
        weights, bias = params[2*i:2*i+2]
        # Never convolve across a section, key change or shuffled block.
        valid = (segments[:-step] == segments[step:])[:, None]
        window = np.zeros((len(x), 3, x.shape[1]), 'f')
        window[step:, 0] = x[:-step] * valid
        window[:, 1] = x
        window[:-step, 2] = x[step:] * valid
        window = window.reshape(len(x), -1)
        z = window @ weights + bias
        if i:
            z += x
        mask = z > 0
        if rng:
            mask &= rng.random(z.shape, dtype='f') > .12
        x = z * mask
        if rng:
            x /= .88
        cache.append((window, valid, mask))
    return x @ params[-2] + params[-1], x, cache


def gradients(x, y, segments, params, steps, rng):
    # Simulate different score quantization grids while preserving beat parity.
    grid = rng.choice([2, 4, 8, 16, 1000], size=(len(x)//64, 1)).repeat(64, axis=0)
    x[:] = np.round(x*grid) / grid
    logits, hidden, cache = forward(x, segments, params, steps, rng)
    grad = np.zeros_like(logits)
    # Auxiliary objectives share the temporal features with the root classifier.
    heads = [(0, 12, 1), (12, 14, .45), (14, 16, .35), (16, 18, .25), (18, 20, .25)]
    for j, (start, end, scale) in enumerate(heads):
        values = logits[:, start:end]
        probs = np.exp(values - values.max(1, keepdims=True))
        probs /= probs.sum(1, keepdims=True)
        probs[np.arange(len(y)), y[:, j]] -= 1
        probs[y[:, j] < 0] = 0
        grad[:, start:end] = probs * scale / len(y)
    grads = [None] * len(params)
    grads[-2:] = [hidden.T @ grad, grad.sum(0)]
    grad = grad @ params[-2].T
    for i in reversed(range(len(steps))):
        window, valid, mask = cache[i]
        grad *= mask
        grad /= .88
        grads[2*i:2*i+2] = [window.T @ grad, grad.sum(0)]
        if i:
            step = steps[i]
            parts = (grad @ params[2*i].T).reshape(len(x), 3, -1)
            grad += parts[:, 1]
            grad[:-step] += parts[step:, 0] * valid
            grad[step:] += parts[:-step, 2] * valid
    return grads


def pack(steps, params):
    layers = []
    for weights, bias in zip(params[::2], params[1::2]):
        matrix = np.rint(weights.T * 1000).astype(int)
        peaks = np.maximum(abs(matrix).max(1), 1)
        quantized = np.rint(matrix * 127 / peaks[:, None]).astype(int)
        rows = np.column_stack((np.rint(bias*1000).astype(int), peaks, quantized))
        layers.append(rows.tolist())
    return dict(steps=steps, layers=layers)


def train(data, validation, steps, use_average):
    rng = np.random.default_rng(2026)
    x, y, segments = data
    val, labels, ids = validation
    params = []
    for i in range(len(steps) + 1):
        a = WIDTH if i == len(steps) else 3 * (WIDTH if i else 25)
        b = 20 if i == len(steps) else WIDTH
        params.extend([rng.normal(0, (2/a)**.5, (a, b)).astype('f'), np.zeros(b, 'f')])
    mean, variance = [[np.zeros_like(p) for p in params] for _ in range(2)]
    average = [p.copy() for p in params]
    best = 0
    epochs = 48 if use_average else 42
    for epoch in range(epochs):
        order = np.roll(np.arange(len(x)), rng.integers(64))[:len(x)//64*64].reshape(-1, 64)
        rng.shuffle(order)
        lr = .001 if epoch < (38 if use_average else 31) else .0003
        for j in range(0, len(order), 8):
            idx = order[j:j+8].flatten()
            block = segments[idx] + np.repeat(np.arange(len(idx)//64)*len(segments), 64)
            grads = gradients(x[idx], y[idx], block, params, steps, rng)
            for p, g, m, v in zip(params, grads, mean, variance):
                m[:] = .9*m + .1*g
                v[:] = .999*v + .001*g**2
                p -= lr*m / (np.sqrt(v) + 1e-7)
            if use_average:
                for a, p in zip(average, params):
                    a += .008*(p-a)
        evaluated = average if use_average else params
        scores = forward(val, ids, evaluated, steps)[0]
        keep = labels[:, 0] >= 0
        accuracy = np.mean(scores[keep, :12].argmax(1) == labels[keep, 0])
        if accuracy > best:
            best = accuracy
            model = pack(steps, evaluated)
    print(steps, best, flush=True)
    return model


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dataset", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    training, validation = [], []
    for folder in sorted(args.dataset.glob("[0-9][0-9][0-9]")):
        index = int(folder.name)
        if index == 710 or index % 20 == 0:
            continue
        (validation if index % 10 == 0 else training).extend(examples(folder))
    data, val = dataset(training), dataset(validation)
    print("Training / validation frames", len(data[0]), len(val[0]), flush=True)
    models = [train(data, val, [1, 1, 2, 4, 1, 8, 1], True),
              train(data, val, [1, 1, 2, 4, 8, 1], False)]
    args.output.write_text(
        "// Generated by tools/train-harmony.py using POP909. See docs/PLAYBACK_AUDIO.md.\n"
        "export const models: { steps: number[]; layers: number[][][] }[] = "
        + json.dumps(models, separators=(',', ':')).replace('],[', '],\n[') + '\n')
