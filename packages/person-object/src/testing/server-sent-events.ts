// Reads a server-sent event stream one frame at a time, for tests that follow the change feed.

import { z } from 'zod';

export type Frame = { id?: string; event?: string; data: string };

/** A frame the feed sent as an event: it has an id, and its data is a JSON object. */
export type EventFrame = Frame & { id: string; json: Record<string, unknown> };

const jsonObject = z.record(z.string(), z.unknown());

export type FrameReader = {
  /** The next frame, heartbeats included. Rejects when the stream ends first. */
  next(): Promise<Frame>;
  /** The next frame that carries an id, which is the next event the feed sent. */
  nextEvent(): Promise<EventFrame>;
  /** Reads until the server says the replay is over, and returns the events before it. */
  untilReplayComplete(): Promise<EventFrame[]>;
  close(): Promise<void>;
};

function parseFrame(block: string): Frame {
  const frame: Frame = { data: '' };
  const data: string[] = [];
  for (const line of block.split('\n')) {
    const separator = line.indexOf(':');
    const field = separator < 0 ? line : line.slice(0, separator);
    const value = separator < 0 ? '' : line.slice(separator + 1).replace(/^ /, '');
    if (field === 'id') frame.id = value;
    else if (field === 'event') frame.event = value;
    else if (field === 'data') data.push(value);
  }
  frame.data = data.join('\n');
  return frame;
}

export function readFrames(body: ReadableStream<Uint8Array>): FrameReader {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const pending: Frame[] = [];
  let buffered = '';

  async function next(): Promise<Frame> {
    for (;;) {
      const ready = pending.shift();
      if (ready) return ready;
      const chunk = await reader.read();
      if (chunk.done) throw new Error('The event stream ended');
      buffered += decoder.decode(chunk.value, { stream: true });
      let boundary = buffered.indexOf('\n\n');
      while (boundary >= 0) {
        const block = buffered.slice(0, boundary);
        buffered = buffered.slice(boundary + 2);
        if (block.trim().length > 0) pending.push(parseFrame(block));
        boundary = buffered.indexOf('\n\n');
      }
    }
  }

  /** `frame` as an event, or `undefined` when it is a heartbeat. */
  function asEvent(frame: Frame): EventFrame | undefined {
    if (frame.id === undefined) return undefined;
    return { ...frame, id: frame.id, json: jsonObject.parse(JSON.parse(frame.data)) };
  }

  async function nextEvent(): Promise<EventFrame> {
    for (;;) {
      const event = asEvent(await next());
      if (event) return event;
    }
  }

  return {
    next,
    nextEvent,
    async untilReplayComplete() {
      const events: EventFrame[] = [];
      for (;;) {
        const frame = await next();
        const event = asEvent(frame);
        if (event) events.push(event);
        else if (frame.event === 'ping' && frame.data.includes('"replayComplete":true')) {
          return events;
        }
      }
    },
    close: () => reader.cancel(),
  };
}
