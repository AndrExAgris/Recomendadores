/**
 * Contrato do adaptador (plano, "Contrato do adaptador"). Cada mídia é um adaptador com estas funções;
 * mídia nova = adaptador novo, sem mexer no motor.
 */
export const FUNCOES = Object.freeze({
  importar: { obrigatoria: true, descricao: 'Lê o histórico do usuário e devolve registros' },
  resolver: { obrigatoria: true, descricao: 'Liga cada registro a uma obra canônica do catálogo, com casamento exato' },
  metadados: { obrigatoria: true, descricao: 'Busca gêneros, tags, criadores e popularidade de uma obra, com cache' },
  candidatos: { obrigatoria: true, descricao: 'Devolve obras que o usuário ainda não tem, a partir do perfil' },
  gosto: { obrigatoria: true, descricao: 'Converte o registro em nota de 0 a 1 (nota, favorito, curtido, horas)' },
  pesosPadrao: { obrigatoria: true, descricao: 'Pesos iniciais de gênero, tag, criador e popularidade daquela mídia' },
  continuacoes: { obrigatoria: false, descricao: 'Lista sequências e próximos volumes de séries já começadas' },
  porUsuarios: { obrigatoria: false, descricao: 'Recomendação baseada em usuários parecidos' },
});

/**
 * Confere um adaptador. Devolve a lista de problemas (vazia = ok).
 * Além das funções, o adaptador declara: id, midias (as do modelo que ele cobre) e filtrosExtras
 * (ex.: dublagem em português nos animes), cada um com { id, nome, tipo }.
 */
export function validarAdaptador(a) {
  const problemas = [];
  if (!a || typeof a !== 'object') return ['adaptador vazio'];
  if (!a.id) problemas.push('falta id');
  if (!Array.isArray(a.midias) || !a.midias.length) problemas.push('falta midias');
  for (const [nome, f] of Object.entries(FUNCOES)) {
    if (a[nome] === undefined) { if (f.obrigatoria) problemas.push(`falta a função obrigatória ${nome}`); continue; }
    if (typeof a[nome] !== 'function') problemas.push(`${nome} não é função`);
  }
  if (a.filtrosExtras !== undefined && !Array.isArray(a.filtrosExtras)) problemas.push('filtrosExtras não é lista');
  for (const f of a.filtrosExtras || []) if (!f.id || !f.nome || !f.tipo) problemas.push(`filtro extra incompleto: ${JSON.stringify(f)}`);
  return problemas;
}
