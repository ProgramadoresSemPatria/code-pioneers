/** Stub ainda sem implementação. `task` é o código da tarefa dona (ex.: 'T7'). */
export class NotImplementedError extends Error {
  constructor(task: string) {
    super(`Não implementado (${task})`);
    this.name = 'NotImplementedError';
  }
}
