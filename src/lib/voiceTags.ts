export const groups = ["Pitch", "Age", "Texture", "Delivery", "Accent", "Gender", "Persona", "Use"] as const;
export type Group = typeof groups[number];
export type Tags = Partial<Record<Group, string[]>>;

type Metadata = {
  pitch?: string; gender?: string; accent?: string; persona?: string;
  context?: string; description?: string; display_name?: string;
};

// These are text matches in the preset listing, never estimates from the audio.
const descriptors = {
  Age: [
    ["Older", /\b(?:elderly|older|senior|aged voice|old (?:man|woman)|sixties|seventies|eighties|[6789]0s)\b/i],
    ["Mature", /\bmature\b/i],
    ["Middle-aged", /\bmiddle[ -]aged?\b/i],
    ["Young", /\b(?:young|youthful|teenager|teenage)\b/i],
  ],
  Texture: [
    ["Gravelly", /\b(?:gravelly|gravel|gritty|grit|rough|rugged)\b/i],
    ["Raspy", /\b(?:raspy|rasp|rasping|hoarse|husky)\b/i],
    ["Gruff", /\b(?:gruff|growly|growling)\b/i],
    ["Nasal", /\b(?:nasal|nasally|nasality)\b/i],
    ["Deep", /\b(?:deep|baritone|bass)\b/i],
    ["Breathy", /\b(?:breathy|airy)\b/i],
    ["Smooth", /\b(?:smooth|silky|velvety)\b/i],
    ["Resonant", /\bresonant\b/i],
    ["Clear", /\b(?:clear|crisp)\b/i],
    ["Soft", /\bsoft\b/i],
  ],
  Delivery: [
    ["Dry", /\b(?:dry|deadpan|wry)\b/i],
    ["Sarcastic", /\b(?:sarcastic|sarcasm|sardonic|snarky)\b/i],
    ["Grumpy", /\b(?:grumpy|cranky|irritable|grouchy)\b/i],
    ["Playful", /\b(?:playful|mischievous|cheeky)\b/i],
    ["Warm", /\b(?:warm|warmth)\b/i],
    ["Conversational", /\b(?:conversational|casual|informal)\b/i],
    ["Energetic", /\b(?:energetic|lively|animated|upbeat)\b/i],
    ["Calm", /\b(?:calm|relaxed|soothing)\b/i],
    ["Measured", /\b(?:measured|deliberate)\b/i],
    ["Fast", /\b(?:brisk|fast|rapid|quick)\b/i],
  ],
} satisfies Partial<Record<Group, [string, RegExp][]>>;

export function catalogTags(v: Metadata, newYork = false): Tags {
  const tags: Tags = {};
  function add(group: Group, raw?: string) {
    const value = raw?.trim().replace(/\s+/g, " ");
    if (!value) return;
    const label = value[0].toUpperCase() + value.slice(1);
    const items = tags[group] ??= [];
    if (!items.some(t => t.toLowerCase() === label.toLowerCase())) items.push(label);
  }
  if (v.pitch) add("Pitch", v.pitch.toLowerCase() + " pitch");
  add("Gender", v.gender?.toLowerCase());
  if (newYork) add("Accent", "New York");
  add("Accent", v.accent);
  const text = [v.display_name, v.description, v.persona, v.context].join(" ");
  for (const group of ["Age", "Texture", "Delivery"] as const) {
    for (const [label, expression] of descriptors[group]) {
      if (expression.test(text)) add(group, label);
    }
  }
  for (const item of v.persona?.split(/[,;|]/) ?? []) {
    if (!Object.values(tags).some(list => list.some(t => t.toLowerCase() === item.trim().toLowerCase()))) {
      add("Persona", item);
    }
  }
  for (const item of v.context?.split(/[,;|]/) ?? []) add("Use", item);
  return tags;
}

type Tagged = { tags?: Tags };
export function matchesTags(v: Tagged, selection: Tags, skip?: Group) {
  return groups.every(group => group === skip || !selection[group]?.length ||
    selection[group]?.some(label => v.tags?.[group]?.includes(label)));
}

export function toggleTag(selection: Tags, group: Group, label: string): Tags {
  const current = selection[group] ?? [];
  return { ...selection, [group]: current.includes(label)
    ? current.filter(t => t !== label) : [...current, label] };
}

// For each group, show counts after applying the other groups. Keep selected
// tags visible even if a search, scope or saved filter brings the count to zero.
export function tagCounts(voices: Tagged[], selection: Tags, group: Group) {
  const counts = new Map<string, number>();
  for (const v of voices) {
    const labels = v.tags?.[group];
    if (!labels) continue;
    const eligible = matchesTags(v, selection, group);
    for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + Number(eligible));
  }
  for (const label of selection[group] ?? []) {
    if (!counts.has(label)) counts.set(label, 0);
  }
  return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
}
