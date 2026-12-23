// What a test reads out of an answer, parsed and not assumed.
import { captureSchema, type Capture } from '@barnegat/protocol';
import { z } from 'zod';

export const rpcReplySchema = z.object({
  result: z.record(z.string(), z.unknown()).optional(),
  error: z
    .object({
      code: z.number(),
      message: z.string(),
      data: z.looseObject({ weftCode: z.string(), httpStatus: z.number() }),
    })
    .optional(),
});

export type RpcReply = z.infer<typeof rpcReplySchema>;

/** The `error` word of a REST refusal. */
export async function errorOf(response: Response): Promise<string> {
  return z.looseObject({ error: z.string() }).parse(await response.json()).error;
}

/** The capture in a reply's `item`. */
export function itemOf(reply: RpcReply): Capture {
  return captureSchema.parse(reply.result?.['item']);
}

/** A response's event stream, which a subscription always has. */
export function streamOf(response: Response): ReadableStream<Uint8Array> {
  if (response.body === null) throw new Error('The response has no body');
  return response.body;
}
