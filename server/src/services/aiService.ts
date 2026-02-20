import Anthropic from '@anthropic-ai/sdk';

type ChatMessage = {
  role: 'user' | 'assistant';
  content: string;
};

type StreamResult = {
  text: string;
  usage?: {
    inputTokens: number;
    outputTokens: number;
  };
};

const SYSTEM_PROMPT =
  'You are a professional career and networking assistant inside a LinkedIn-like platform called ConnectAI. Help users with career advice, job search strategy, professional messaging, and networking. Be concise and actionable.';

const model = process.env.AI_MODEL ?? 'claude-sonnet-4-20250514';

function getAnthropicClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    throw new Error('ANTHROPIC_API_KEY is not configured');
  }

  return new Anthropic({ apiKey });
}

export async function streamCareerAssistantResponse(
  history: ChatMessage[],
  onToken: (token: string) => void,
): Promise<StreamResult> {
  const anthropic = getAnthropicClient();

  const stream = anthropic.messages.stream({
    model,
    system: SYSTEM_PROMPT,
    max_tokens: 1024,
    messages: history.map((message) => ({
      role: message.role,
      content: message.content,
    })),
  });

  let fullText = '';
  for await (const token of stream.textStream) {
    fullText += token;
    onToken(token);
  }

  const finalMessage = await stream.finalMessage();

  return {
    text: fullText,
    usage: finalMessage.usage
      ? {
          inputTokens: finalMessage.usage.input_tokens,
          outputTokens: finalMessage.usage.output_tokens,
        }
      : undefined,
  };
}
