/**
 * Motor comum (plano, "Motor comum"). Esqueleto: as sete etapas já têm nome, ordem e formato de entrada e
 * saída, mas ainda não fazem nada. A fase 3 (filmes) preenche cada uma, partindo do motor.js atual dos filmes
 * e das regras de franquia do recomendador de animes (docs/inventario.md).
 *
 * Desempenho: no máximo cerca de 1 minuto por execução, sem crescer muito com o tamanho do histórico;
 * metadados vêm do cache do banco.
 */
import { perfilVazio } from '../modelo.js';

/** 1. Perfil a partir dos registros, com favoritos e curtidos pesando mais que a nota sozinha. */
export function montarPerfil(midia, registros, obras, pesos) {
  return perfilVazio(midia);
}

/** 2. Pontuação por conteúdo: gêneros, tags e criadores, pesados pelo perfil. */
export function pontuar(candidatos, perfil, pesos) {
  return candidatos.map((obra) => ({ obra, pontos: 0, partes: [] }));
}

/** 3. Diversidade: limite por criador e por franquia, penalidade para muitas parecidas seguidas. */
export function diversificar(lista, opcoes) {
  return lista;
}

/** 4. Exclui o que o usuário já tem, incluindo outras edições e traduções (pela obra canônica). */
export function excluirConhecidas(lista, registros) {
  const conhecidas = new Set(registros.map((r) => r.obra));
  return lista.filter((item) => !conhecidas.has(item.obra.id));
}

/** 5. Ajuste pela popularidade, com peso configurável por mídia. */
export function ajustarPopularidade(lista, pesos) {
  return lista;
}

/** 6. Filtros comuns (ano, gênero, obra concluída, nota mínima) e os extras do adaptador. */
export function filtrar(lista, filtros, filtrosExtras = []) {
  return lista;
}

/** 7. Explicação: quais gêneros, tags e criadores mais pesaram. */
export function explicar(lista, perfil) {
  return lista.map((item) => ({ ...item, motivos: [] }));
}

/** Roda as sete etapas. Com o motor vazio, devolve o perfil vazio e nenhuma recomendação. */
export function recomendar({ midia, registros = [], obras = new Map(), candidatos = [], pesos = {}, filtros = {}, filtrosExtras = [] }) {
  const perfil = montarPerfil(midia, registros, obras, pesos);
  let lista = pontuar(candidatos, perfil, pesos);
  lista = excluirConhecidas(lista, registros);
  lista = ajustarPopularidade(lista, pesos);
  lista = filtrar(lista, filtros, filtrosExtras);
  lista = diversificar(lista, {});
  lista = explicar(lista, perfil);
  return { perfil, recomendacoes: lista };
}
