/**
 * Structural requirements for agent-authored skills (5m.5). Every skill the agent writes must read
 * like the bundled coding skills: a title, when-to-use, a hard rule, a numbered process, a
 * rationalizations table and red flags — no one-paragraph filler skills.
 *
 * Shared by `create_skill` / `update_skill` (reject an invalid body with the list of what is
 * missing) and by the library test (bundled coding skills must pass the same check).
 */

export const SKILL_MIN_BODY_CHARS = 1000

/** Missing structural requirements for a skill body; empty array = structure is fine. */
export function checkSkillStructure(body: string): string[] {
  const missing: string[] = []
  const text = body.replace(/\r\n/g, '\n')
  if (!/^#\s+\S/m.test(text)) missing.push('a title line starting with "# "')
  const h2 = text.split('\n').filter((l) => /^##\s+\S/.test(l))
  if (h2.length < 3) missing.push('at least 3 "## " sections')
  if (!h2.some((l) => /when\s+to\s+use|when\s+not\s+to\s+use/i.test(l))) missing.push('a "## When to Use" section')
  if (!h2.some((l) => /iron\s+law|\brules?\b|\blaws\b/i.test(l)))
    missing.push('a "## Rules" or "## The Iron Law" section')
  if (!h2.some((l) => /rationali[sz]ation/i.test(l)))
    missing.push('a "## Common rationalizations" section (table: Excuse | Reality)')
  if (!h2.some((l) => /red\s+flags/i.test(l))) missing.push('a "## Red flags" section')
  const steps = (text.match(/^\s*\d+\.\s+\S/gm) ?? []).length
  if (steps < 3) missing.push('a numbered process with at least 3 steps')
  const len = text.trim().length
  if (len < SKILL_MIN_BODY_CHARS) {
    missing.push(`real depth — the body is ${len} characters (minimum ${SKILL_MIN_BODY_CHARS})`)
  }
  return missing
}
