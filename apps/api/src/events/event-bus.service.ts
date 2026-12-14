import { EventEmitter } from "node:events";
import { Injectable } from "@nestjs/common";
import type { StudioEvent } from "@sayai/contracts";

@Injectable()
export class EventBusService {
  private readonly emitter = new EventEmitter();

  constructor() {
    this.emitter.setMaxListeners(100);
  }

  emit(event: StudioEvent): void {
    this.emitter.emit("studio", event);
  }

  subscribe(listener: (event: StudioEvent) => void): () => void {
    this.emitter.on("studio", listener);
    return () => {
      this.emitter.off("studio", listener);
    };
  }
}
