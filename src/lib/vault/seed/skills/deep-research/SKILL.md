---
name: deep-research
description: Use when the user asks for a research report, comparison or a deep dive on a topic. Plans queries, searches the web, reads sources, cross-checks facts, then writes a cited note to the vault and answers with sources.
---

# Deep research

Use this skill for questions that need more than one source: "research X", "compare A and B",
"what's the state of …", market/tech overviews, fact checks across several sources.

## Steps

1. **Plan** — restate the question in one line, then list 3–5 search queries that cover it
   from different angles (overview, latest news, criticism, numbers/data, official sources).
2. **Search** — run the queries with `web_search`. Do not stop at the first result page; keep
   the most promising URLs from every angle.
3. **Read** — pick 3–5 sources and open them with `web_extract`. Prefer primary sources
   (official docs, papers, reports) over aggregators. If extraction fails or the page needs
   a renderer, try another source instead of repeating the same URL.
4. **Cross-check** — compare what the sources say. Mark facts confirmed by two or more
   independent sources; flag disagreements, dates and numbers that differ, and anything that
   looks outdated or promotional.
5. **Write the note** — create one note with `create_content` in a fitting workspace, titled
   after the topic. Structure it as:
   - a 2–4 sentence summary at the top,
   - findings grouped by sub-question (short paragraphs or bullets, no filler),
   - a `## Sources` list at the end: `- [Title](url) — what this source supported`.
6. **Answer** — reply in chat with the key findings (concise, no wall of text) and link the
   notes with `[Title](flowr:note/<path>)`. Cite sources inline as markdown links. Mention
   open questions or weak evidence instead of guessing.

## Rules

- Never invent sources, numbers or quotes; every claim in the note must trace to a source
  you actually extracted.
- If the topic is time-sensitive, check dates on the sources and say what is current as of
  today.
- Keep the note readable: headings for sections, bullets for lists, no raw URLs outside the
  Sources section.
