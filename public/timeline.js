export const transitionLabels = Object.freeze({
  claim: 'Claimed',
  submit: 'Submitted',
  review: 'Accepted',
  reopen: 'Reopened',
});

export const timelineRanges = Object.freeze({
  minute: { step: 5_000, label: 'Last minute', start: '1 min ago', middle: '30 s ago' },
  hour: { step: 300_000, label: 'Last hour', start: '1 hr ago', middle: '30 min ago' },
});

export function bucketTransitions(events, now, range) {
  const count = 12;
  const { step } = timelineRanges[range];
  const end = Math.floor(now / step) * step + step;
  const start = end - count * step;
  const buckets = Array.from({ length: count }, () => ({ claim: 0, submit: 0, review: 0, reopen: 0 }));
  for (const event of events) {
    const at = Date.parse(event.occurredAt);
    if (!Number.isFinite(at) || at < start || at > now || !Object.hasOwn(transitionLabels, event.kind)) continue;
    buckets[Math.floor((at - start) / step)][event.kind]++;
  }
  return buckets;
}
