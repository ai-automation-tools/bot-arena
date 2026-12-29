/**
 * @fileOverview Post-match summary, efficiency analysis and failure diagnosis.
 *
 * Template-based since Genkit was removed on 2026-10-22: the report restates the match data it
 * is given, with no model call and no API key. The roadmap's optional AI commentary item brings the AI
 * audit back; AUDITOR_PROMPT is the prompt to send it.
 *
 * - postMatchAuditor - A function that handles the post-match analysis process.
 * - PostMatchAuditorInput - The input type for the postMatchAuditor function.
 * - PostMatchAuditorOutput - The return type for the postMatchAuditor function.
 */

export type PostMatchAuditorInput = {
  /** A detailed summary of the match. */
  matchSummary: string;
  /** Performance metrics per agent, in seat order. */
  agentMetrics: string[];
};

export type PostMatchAuditorOutput = {
  /** A strategic summary of the match. */
  strategicSummary: string;
  /** An analysis of the efficiency of each agent. */
  efficiencyAnalysis: string;
  /** A diagnosis of any failures that occurred during the match. */
  failureDiagnosis: string;
};

export const AUDITOR_PROMPT = `You are an expert AI analyst reviewing a Bot Arena match.

  Provide a strategic summary, efficiency analysis, and failure diagnosis based on the provided match data.

  Match Summary: {{{matchSummary}}}
  Agent Metrics, one line per agent:
  {{{agentMetrics}}}

  Strategic Summary:
  Efficiency Analysis:
  Failure Diagnosis:`;

export async function postMatchAuditor(input: PostMatchAuditorInput): Promise<PostMatchAuditorOutput> {
  const violations = input.agentMetrics.map((metrics) => Number(metrics.match(/Violations: (\d+)/)?.[1] ?? 0));

  return {
    strategicSummary: input.matchSummary.trim(),
    efficiencyAnalysis: input.agentMetrics.map((metrics, i) => `Agent ${i + 1}: ${metrics.trim()}`).join('\n'),
    failureDiagnosis: violations.every((v) => v === 0)
      ? `No rule violations recorded for ${violations.length > 2 ? 'any' : 'either'} agent.`
      : `Rule violations recorded: ${violations.map((v, i) => `Agent ${i + 1} ${v}`).join(', ')}.`,
  };
}
