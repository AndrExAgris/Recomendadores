/** Os filtros da aba Amigos, sem página nem rede (testados em testes/grupo.test.js). */

export const FILTROS_PADRAO = () => ({ todos: false, faltam: "", modo: "", preco: "", desconhecido: false, remoto: false, descobrir: false });

/** c: um jogo do grupo, com tem e faltam (quem tem e quem não tem na conta). F: os filtros. */
export function passaNoGrupo(c, F) {
  const ninguem = !c.tem.length;
  if (ninguem && !F.descobrir) return false;
  if (F.todos && c.faltam.length) return false;
  // a descoberta falta para todos por definição: quem a ligou quer vê-la mesmo com um máximo de pessoas sem o jogo
  if (F.faltam !== "" && !ninguem && c.faltam.length > +F.faltam) return false;
  if (F.modo && !c.modos.includes(F.modo)) return false;
  if (F.desconhecido && c.cabe === "desconhecido") return false;
  if (F.remoto && !c.remoto) return false;
  // o preço só importa para o pago que falta a alguém: o gratuito cabe em qualquer bolso
  return !F.preco || !c.faltam.length || c.gratis || (F.preco === "oferta" ? c.desconto > 0 : c.centavos <= +F.preco * 100);
}

/** O título da seção e do cartão. */
export function textoFaltam({ tem, faltam, gratis }) {
  if (!faltam.length) return "Todos têm";
  if (!tem.length) return gratis ? "Ninguém tem, grátis" : "Ninguém tem";
  return faltam.length === 1 ? "Falta 1 pessoa" : `Faltam ${faltam.length} pessoas`;
}
