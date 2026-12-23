/**
 * Ajustes do botão de cada filme, num arquivo por perfil: dados/ajustes/filmes-<usuário>.json.
 * Separado do banco (dados do Letterboxd e cache) de propósito: sobrevive a nova importação, atualização e
 * reconstrução, e apagar o arquivo à mão volta ao estado sem ajustes.
 */
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const ACOES = ['mais', 'menos', 'nenhuma'];
const ALVO = /^(filme|diretor|roteirista|ator|genero|tema|franquia|epoca|pais):[\w-]{1,20}$/;
const invalido = (m) => Object.assign(new Error(m), { status: 400 });

export class Ajustes {
  constructor(pasta) { this.dir = join(pasta, 'ajustes'); }

  arquivo(usuario) { return join(this.dir, `filmes-${encodeURIComponent(usuario).replace(/\./g, '%2E')}.json`); }

  /** [{ alvo, nome, acao, filme: { id, t }, quando }] */
  ler(usuario) {
    try {
      const l = JSON.parse(readFileSync(this.arquivo(usuario), 'utf8')).ajustes;
      return Array.isArray(l) ? l.filter((a) => ALVO.test(a?.alvo) && ACOES.includes(a.acao)) : [];
    } catch (e) { if (e.code !== 'ENOENT') console.warn('Arquivo de ajustes ilegível, sigo sem ajustes:', e.message); return []; }
  }

  gravar(usuario, ajustes) {
    mkdirSync(this.dir, { recursive: true });
    const destino = this.arquivo(usuario);
    writeFileSync(destino + '.novo', JSON.stringify({ versao: 1, ajustes }, null, 2));
    renameSync(destino + '.novo', destino);
    return ajustes;
  }

  /** Um pedido por motivo: o novo substitui o anterior do mesmo motivo. */
  marcar(usuario, acao, motivos, filme) {
    if (!ACOES.includes(acao)) throw invalido('Ação desconhecida.');
    if (!Array.isArray(motivos) || !motivos.length || motivos.some((m) => !ALVO.test(m?.alvo))) throw invalido('Escolha ao menos um motivo.');
    const novos = new Set(motivos.map((m) => m.alvo)), quando = new Date().toISOString();
    return this.gravar(usuario, [...this.ler(usuario).filter((a) => !novos.has(a.alvo)),
      ...motivos.map((m) => ({ alvo: m.alvo, nome: String(m.nome || '').slice(0, 120), acao, filme: filme ? { id: +filme.id, t: String(filme.t || '').slice(0, 200) } : null, quando }))]);
  }

  desfazer(usuario, alvo) { return this.gravar(usuario, this.ler(usuario).filter((a) => a.alvo !== alvo)); }
  limpar(usuario) { rmSync(this.arquivo(usuario), { force: true }); return []; }
}
