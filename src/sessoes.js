/**
 * Logins temporários (decisão do André, 15/12/2026): o login do Skoob (e qualquer outro que vier) vive só
 * na memória deste processo, enquanto o container estiver de pé. Nunca vai para o banco, para o disco nem
 * para o log. Derrubou o container, faz login de novo.
 */
import { randomUUID } from 'node:crypto';

const sessoes = new Map();

/** Guarda os dados de login de uma mídia e devolve o id da sessão (o que a página guarda). */
export function abrirSessao(midia, dados) {
  const id = randomUUID();
  sessoes.set(id, { midia, dados, criada: Date.now() });
  return id;
}

export function lerSessao(id) {
  return sessoes.get(id)?.dados ?? null;
}

export function encerrarSessao(id) {
  return sessoes.delete(id);
}

/** Quantas sessões abertas (para a página de estado). */
export function contarSessoes() {
  return sessoes.size;
}
