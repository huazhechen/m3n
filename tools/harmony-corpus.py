"""Convert locally supplied POP909 or Sheet Sage annotations to benchmark JSONL."""
import argparse
import gzip
import itertools
import json
import bisect
from pathlib import Path


def pitch(name):
    return "C D EF G A B".index(name[0]) + name.count("#") - name.count("b")


def labels(path):
    spans = [line.split() for line in path.read_text().splitlines() if line.strip()]
    starts = [float(a) for a, _, _ in spans]
    return lambda t: spans[max(0, bisect.bisect_right(starts, t) - 1)][2]


def examples(folder):
    import numpy as np
    import pretty_midi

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


def pop909(folder):
    for song in sorted(folder.glob('[0-9][0-9][0-9]')):
        index = int(song.name)
        split = ('review' if index == 710 else 'recheck' if index % 20 == 0 else
                 'validation' if index % 10 == 0 else 'development')
        segments = []
        for seq in examples(song):
            segments.append([[x.flatten().round(4).tolist(), root, label.partition(':')[2]]
                             for x, root, label in seq])
        yield dict(source='POP909', song=song.name, split=split, segments=segments)


def hook_frames(a):
    # A meter or key change needs a fresh phase reference. Skip such excerpts.
    if len(a['meters']) != 1 or len(a['keys']) != 1:
        return []
    meter, key = a['meters'][0], a['keys'][0]
    if (meter['beats_per_bar'], meter['beat_unit'], meter['beat'], key['beat']) != (4, 4, 0, 0):
        return []
    scale = tuple(key['scale_degree_intervals'])
    if scale not in [(2, 2, 1, 2, 2, 2), (2, 1, 2, 2, 1, 2)]:
        return []
    base = key['tonic_pitch_class'] + (3 if scale[1] == 1 else 0)
    beats = [[0.] * 12 for _ in range(int(a['num_beats']) // 4 * 4)]
    for note in a['melody']:
        for t in range(max(0, int(note['onset'])), min(len(beats), int(note['offset']) + 1)):
            duration = min(t+1, note['offset']) - max(t, note['onset'])
            if duration > 0:
                beats[t][(note['pitch_class'] - base) % 12] += duration
    segments = []
    seq = []
    for i in range(0, len(beats), 4):
        if sum(map(sum, beats[i:i+4])) < .15:
            seq = []
            continue
        if not seq:
            segments.append(seq)
        for j in [i, i+2]:
            chord = next((c for c in a['harmony'] if c['onset'] <= j+1 < c['offset']), None)
            root, quality = -1, ''
            if chord and chord['root_pitch_class'] is not None:
                root = (chord['root_pitch_class'] - base) % 12
                intervals = tuple(chord['root_position_intervals'])
                quality = {(4, 3): 'maj', (3, 4): 'min', (3, 3): 'dim', (5, 2): 'sus4',
                           (4, 3, 3): '7', (4, 3, 4): 'maj7', (3, 4, 3): 'min7',
                           (3, 3, 4): 'hdim7'}.get(intervals, 'other')
                if chord.get('inversion'):
                    quality += '/inv'
            seq.append([beats[j] + beats[j+1], root, quality])
    return segments


def hooktheory(path):
    with (gzip.open if path.suffix == '.gz' else open)(path, 'rt') as f:
        corpus = json.load(f)
    songs = {}
    for ident, item in corpus.items():
        a = item.get('annotations') or {}
        if not all(a.get(k) for k in ('melody', 'harmony', 'keys', 'meters', 'num_beats')):
            continue
        metadata = item.get('hooktheory') or {}
        name = (metadata['artist'] + '/' + metadata['song']
                if metadata.get('artist') and metadata.get('song') else ident)
        split = item['split'].lower()
        song = songs.setdefault(name, dict(source='HookTheory', song=name, split=split, segments=[]))
        if split != song['split']:
            song['split'] = 'mixed'
        song['segments'].extend(hook_frames(a))
    yield from songs.values()


def synthetic():
    # Exhaustive four-chord cells, including repeated chords. Arpeggios
    # provide an unambiguous control. One local substitution tests recovery.
    scale = (0, 2, 4, 5, 7, 9)
    for index, pattern in enumerate(itertools.product(scale, repeat=4)):
        for split in ('repeat', 'exception'):
            seq = []
            for i, root in enumerate(pattern * 4):
                if split == 'exception' and i == 9:
                    root = scale[(scale.index(root) + 2) % len(scale)]
                minor = root in (2, 4, 9)
                third = (root + (3 if minor else 4)) % 12
                fifth = (root + 7) % 12
                for pair in ((root, third), (fifth, third)):
                    vector = [int(pc == note) for note in pair for pc in range(12)]
                    seq.append([vector, root, 'min' if minor else 'maj'])
            yield dict(source='synthetic', song=f'{index}-{split}', split=split, segments=[seq])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', choices=['pop909', 'hooktheory', 'synthetic'])
    parser.add_argument('path', type=Path, nargs='?')
    args = parser.parse_args()
    if args.source != 'synthetic' and not args.path:
        parser.error('a local corpus path is required')
    records = synthetic() if args.source == 'synthetic' else {'pop909': pop909, 'hooktheory': hooktheory}[args.source](args.path)
    for record in records:
        print(json.dumps(record, separators=(',', ':'), allow_nan=False))
