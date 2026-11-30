import type { ScoreWidthCandidatePolicy } from '@m3n/numbered-notation/layout'
import type { StaffMeasurementTask, prepareStaffScore } from '@m3n/score-renderer/staff'
import type { ScoreDocument } from '@m3n/notation'
import type { WidthMeasurement } from '@m3n/numbered-notation/layout'
export function measureStaffWidth(score: ScoreDocument, width: number, settings?: { interactive?: boolean; transpose?: number; tempoScale?: number; measureNumbers?: boolean; includeBass?: boolean; pageMargin?: number; coreGap?: number }, signal?: AbortSignal, options?: { auditLayout?: boolean; candidatePolicy?:ScoreWidthCandidatePolicy; minimumQuality?: number; maximumPageCount?: number; task?: StaffMeasurementTask; onPrepared?: (render: Awaited<ReturnType<typeof prepareStaffScore>>) => void }): Promise<WidthMeasurement & { timings: Record<string, number> }>

export function prepareStaffWidth(score: ScoreDocument, width: number, settings?: Parameters<typeof measureStaffWidth>[2], signal?: AbortSignal, options?: { task?: StaffMeasurementTask; candidatePolicy?: ScoreWidthCandidatePolicy }): Promise<import('@m3n/numbered-notation/layout').PreparedWidthCandidate>
