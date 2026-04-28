import OpenAI from "openai";
import type {
  ChatCompletionMessageParam,
  ChatCompletionChunk,
} from "openai/resources/chat/completions";
import { tools } from "./tools";

// ── Configuration ─────────────────────────────────────────────────────────────

const MODEL = "qwen2.5-coder-14b-instruct";

const openai = new OpenAI({
  baseURL: "http://localhost:1234/v1",
  apiKey: "lm-studio", // LM Studio does not require a real API key
});

const SYSTEM_PROMPT = `You are a helpful AI coding assistant. You can read files,
list directories, write and edit code, and execute shell commands.

Always think step by step about what needs to be done, then use the available
tools to complete the task. If you are unsure about something, say it clearly.

When you finish a task, provide a short summary of what you did.`;

// ── Types ────────────────────────────────────────────────────────────────────

type ToolCall = {
  id: string;
  function: {
    name: string;
    arguments: string;
  };
};

export type Response = {
  content: string | null;
  toolCalls: ToolCall[];
  wantsToUseTools: boolean;
  toMessage: () => ChatCompletionMessageParam;
};

// ── Sending a message to the model ────────────────────────────────────────────

export async function sendMessage(
  conversation: ChatCompletionMessageParam[]
): Promise<Response> {
  const messages: ChatCompletionMessageParam[] = [
    { role: "system", content: SYSTEM_PROMPT },
    ...conversation,
  ];

  const stream = await openai.chat.completions.create({
    model: MODEL,
    messages,
    tools: tools.map((t) => t.definition),
    max_tokens: 4096,
    stream: true,
    temperature: 0.1, // Low temperature for deterministic responses
  });

  // Accumulate streamed response
  let content = "";
  const toolCallMap = new Map<
    number,
    { id: string; name: string; args: string }
  >();
  let finishReason: string | null = null;

  for await (const chunk of stream as AsyncIterable<ChatCompletionChunk>) {
    const choice = chunk.choices[0];
    if (!choice) continue;

    // Accumulate text
    const delta = choice.delta;
    if (delta.content) {
      content += delta.content;
      process.stdout.write(delta.content);
    }

    // Accumulate tool calls (they arrive in chunks)
    if (delta.tool_calls) {
      for (const tc of delta.tool_calls) {
        const idx = tc.index;
        if (!toolCallMap.has(idx)) {
          toolCallMap.set(idx, { id: tc.id ?? "", name: "", args: "" });
        }
        const entry = toolCallMap.get(idx)!;
        if (tc.id) entry.id = tc.id;
        if (tc.function?.name) entry.name += tc.function.name;
        if (tc.function?.arguments) entry.args += tc.function.arguments;
      }
    }

    if (choice.finish_reason) {
      finishReason = choice.finish_reason;
    }
  }

  if (content) process.stdout.write("\n");

  const toolCalls: ToolCall[] = Array.from(toolCallMap.values()).map((tc) => ({
    id: tc.id,
    function: {
      name: tc.name,
      arguments: tc.args,
    },
  }));

  const wantsToUseTools =
    finishReason === "tool_calls" || toolCalls.length > 0;

  return {
    content: content || null,
    toolCalls,
    wantsToUseTools,
    toMessage(): ChatCompletionMessageParam {
      if (wantsToUseTools) {
        return {
          role: "assistant",
          content: content || null,
          tool_calls: toolCalls.map((tc) => ({
            id: tc.id,
            type: "function" as const,
            function: tc.function,
          })),
        };
      }
      return {
        role: "assistant",
        content: content ?? "",
      };
    },
  };
}