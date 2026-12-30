const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');

// 只有引擎明确拒绝本次请求才可继续使用同一进程。协议损坏、超时和退出会关闭通道。
class EngineRequestError extends Error {}

class EngineClient {
  constructor(binary, args = []) {
    this.binary = binary;
    this.args = args;
    this.sequence = 0;
    this.pending = new Map();
  }
  start() {
    if (this.child) return;
    const child = spawn(this.binary, this.args, {
      stdio: ['pipe', 'pipe', 'inherit'],
      windowsHide: true,
    });
    this.child = child;
    const fail = (error) => {
      if (this.child === child) this.close(error);
    };
    child.on('error', fail);
    child.stdin.on('error', fail);
    // 等 stdout 排空再拒绝未完成的请求，避免丢失退出前的最后一帧。
    child.on('close', (code, signal) =>
      fail(new Error('Inference engine exited (' + (signal || code) + ')')),
    );
    const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
    lines.on('error', fail);
    lines.on('line', (line) => {
      if (this.child !== child) return;
      let value;
      try {
        value = JSON.parse(line);
      } catch {
        return fail(new Error('Invalid inference response'));
      }
      const id = value?.id ?? value?.payload?.id;
      if (!Number.isSafeInteger(id) || (!value.type && typeof value.ok !== 'boolean'))
        return fail(new Error('Invalid inference response'));
      const entry = this.pending.get(id);
      if (!entry) return;
      if (value.type) {
        try {
          entry.onEvent?.(value);
        } catch (error) {
          fail(error);
        }
        return;
      }
      this.pending.delete(id);
      entry.cleanup();
      if (value.ok) entry.resolve(value.result);
      else entry.reject(new EngineRequestError(value.error || 'Inference failed'));
    });
  }
  request(type, payload, { signal, onEvent, timeout = 300000 } = {}) {
    signal?.throwIfAborted();
    const id = ++this.sequence;
    return new Promise((resolve, reject) => {
      const line = JSON.stringify({ id, type, payload }) + '\n';
      this.start();
      const cancel = () => this.close(signal?.reason || new Error('Inference cancelled'));
      const timer = setTimeout(() => this.close(new Error('Inference timed out')), timeout);
      signal?.addEventListener('abort', cancel, { once: true });
      const cleanup = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
      };
      this.pending.set(id, { resolve, reject, cleanup, onEvent });
      try {
        this.child.stdin.write(line);
      } catch (error) {
        this.close(error);
      }
    });
  }
  close(error = new Error('Inference engine closed')) {
    for (const entry of this.pending.values()) {
      entry.cleanup();
      entry.reject(error);
    }
    this.pending.clear();
    const child = this.child;
    this.child = null;
    child?.stdin.destroy();
    if (child && child.exitCode === null && !child.signalCode) child.kill();
  }
}
module.exports = { EngineClient, EngineRequestError };
