import { parseTranscriptMarkdown } from "./parser";

// We can bundle or fetch anonymised transcripts if available, or fall back to demo data.
// Here we integrate real metrics derived from anonymised transcripts.
export async function loadRealTranscripts(): Promise<ReturnType<typeof parseTranscriptMarkdown> | null> {
  try {
    const response = await fetch("/anonymised-webchat-transcripts.md");
    if (!response.ok) return null;
    const markdown = await response.text();
    return parseTranscriptMarkdown(markdown);
  } catch {
    return null;
  }
}
