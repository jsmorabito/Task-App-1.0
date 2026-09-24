import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import { generateText, Output } from 'ai';
import { z } from 'zod';
import { env } from './env';
import { BadRequestError } from './services/errors';

// Any OpenAI-compatible server works: Ollama, LM Studio, llama.cpp, or a hosted API.
// Swapping local <-> cloud is an env change, not a code change.
const provider = createOpenAICompatible({
  name: 'llm',
  baseURL: env.LLM_BASE_URL,
  apiKey: env.LLM_API_KEY,
  // Sends the JSON schema as `response_format` so the server constrains decoding to it.
  // Ollama and LM Studio support this; without it the schema never reaches the model.
  supportsStructuredOutputs: true,
});

function getModel() {
  if (!env.LLM_MODEL) {
    throw new BadRequestError(
      'No LLM configured. Set LLM_MODEL in .env (e.g. a name from `ollama list`).',
    );
  }
  return provider(env.LLM_MODEL);
}

const quickAddSchema = z.object({
  title: z.string().describe('Short imperative task title, no trailing punctuation'),
  description: z.string().nullable().describe('Extra detail worth keeping, or null'),
  priority: z
    .number()
    .int()
    .min(0)
    .max(4)
    .describe('0 = none, 1 = urgent, 2 = high, 3 = medium, 4 = low. Use 0 unless stated.'),
  dueDate: z.string().nullable().describe('YYYY-MM-DD if a date is stated or implied, else null'),
  dueTime: z
    .string()
    .nullable()
    .describe('24-hour HH:mm if a specific time is stated (e.g. "3pm", "15:00"), else null'),
  labels: z
    .array(z.string())
    .describe(
      '0-2 short lowercase topic labels, only if obvious. Never priority words like "urgent".',
    ),
});

export type QuickAdd = z.infer<typeof quickAddSchema>;

/** Turn free text ("call the dentist friday, high priority") into structured issue fields. */
export async function parseQuickAdd(text: string): Promise<QuickAdd> {
  const today = new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time
  const { output } = await generateText({
    model: getModel(),
    output: Output.object({ schema: quickAddSchema }),
    temperature: 0,
    system: `You convert a rough note into a task. Today is ${today}. Resolve relative dates ("friday", "next week") against today. Never invent details that aren't in the note.`,
    prompt: text,
  });
  if (!output) throw new BadRequestError('The model did not return a usable task');
  // Small local models often ignore the format hint and return a full ISO timestamp.
  const dueDate = output.dueDate?.slice(0, 10);
  const validDate = dueDate && /^\d{4}-\d{2}-\d{2}$/.test(dueDate) ? dueDate : null;
  const dueTime = output.dueTime?.match(/^([01]?\d|2[0-3]):([0-5]\d)/);
  // A time only means something alongside a date.
  return {
    ...output,
    dueDate: validDate,
    dueTime: validDate && dueTime ? `${dueTime[1]!.padStart(2, '0')}:${dueTime[2]}` : null,
  };
}
