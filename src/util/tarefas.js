/**
 * Tarefas em segundo plano (importar, recomendar): a página recebe um id e consulta o progresso.
 * Ficam só na memória e somem 30 minutos depois de terminar.
 */
import { randomUUID } from 'node:crypto';

const tarefas = new Map();

export function iniciarTarefa(fn) {
  const id = randomUUID();
  const t = { id, estado: 'rodando', mensagem: 'Começando…', progresso: null, resultado: null, erro: null, inicio: Date.now() };
  tarefas.set(id, t);
  const progresso = (mensagem, p = null) => { t.mensagem = mensagem; t.progresso = p; };
  Promise.resolve().then(() => fn(progresso)).then(
    (r) => { t.estado = 'pronta'; t.resultado = r; },
    (e) => { console.error('Tarefa falhou:', e); t.estado = 'erro'; t.erro = e.message || String(e); },
  ).finally(() => { t.fim = Date.now(); setTimeout(() => tarefas.delete(id), 30 * 60e3).unref(); });
  return id;
}

export function lerTarefa(id) {
  const t = tarefas.get(id);
  if (!t) return null;
  const { resultado, ...resto } = t;
  return t.estado === 'pronta' ? { ...resto, resultado } : resto;
}
