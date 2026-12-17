import { test } from 'node:test';
import assert from 'node:assert/strict';
import { razao, parecido, autoresBatem, peso, tituloBase, semEdicao, limparAssuntos, lerCorrecao } from '../src/adaptadores/livros/obras.js';
import { normalizar, analisarPagina, idDoToken, limparToken } from '../src/adaptadores/livros/skoob.js';

test('razão de semelhança igual à do difflib do Python', () => {
  assert.equal(razao('dostoievski', 'dostoyevsky').toFixed(6), (0.8181818181818182).toFixed(6));
  assert.equal(razao('senhor dos aneis', 'senhor das moscas').toFixed(6), (0.7272727272727273).toFixed(6));
  assert.equal(razao('', ''), 1);
});

test('títulos e autores casam como no antigo', () => {
  assert.equal(parecido('O Hobbit', 'The Hobbit'), 1);
  assert.ok(parecido('Duna', 'Dune') < 0.88);
  assert.ok(parecido('Fundação: edição especial', 'Fundação') >= 0.95);
  assert.ok(autoresBatem(['Fiódor Dostoiévski'], ['Fyodor Dostoyevsky']));
  assert.ok(!autoresBatem(['Jane Austen'], ['Isaac Asimov']));
  assert.equal(tituloBase('O Nome do Vento: A Crônica do Matador do Rei'), 'nome do vento');
  assert.equal(semEdicao('The Lord of the Rings Deluxe Illustrated Edition'), 'lord of the rings edition');
  assert.deepEqual(limparAssuntos(['Fiction', 'Science fiction', 'Fiction, science fiction, general', 'nyt:bestseller', 'Space warfare -- Fiction']), ['science fiction', 'space warfare']);
  assert.deepEqual(lerCorrecao('https://openlibrary.org/works/OL27448W/x'), ['ol', 'OL27448W']);
});

test('pesos da estante: quero ler 0,3; lendo só pela nota; abandonado contra', () => {
  assert.equal(peso({ status: 'quero_ler' }), 0.3);
  assert.equal(peso({ status: 'lendo' }), 0);
  assert.ok(peso({ status: 'lendo', nota: 5 }) > 0.9);
  assert.equal(peso({ status: 'abandonado' }), -0.6);
  assert.ok(peso({ status: 'abandonado', nota: 1 }) < -0.6);
  assert.equal(peso({ status: 'abandonado', nota: 5 }), -0.6);
  assert.equal(peso({ status: 'lido' }), 0.3);
  assert.equal(peso({ status: 'lido', nota: 5 }), 1);
});

test('estante do Skoob: campos achados pelo nome', () => {
  const itens = [1, 2, 3].map((i) => ({ id: i, type: ['read', 'reading', 'abandoned'][i - 1], rating: i * 2,
    book: { id: 100 + i, title: 'Livro ' + i, isbn: '978859431868' + i, pages: 100 * i, author: 'Fulano de Tal', cover: { big: 'https://x/c.jpg' } } }));
  const { livros, mapa } = normalizar(itens);
  assert.equal(mapa.titulo, 'book.title');
  assert.deepEqual(livros.map((l) => l.status), ['lido', 'lendo', 'abandonado']);
  assert.deepEqual(livros.map((l) => l.nota), [2, 4, 3]);   // acima de 5 é escala de 10
  assert.deepEqual(livros[0].autores, ['Fulano de Tal']);
  assert.equal(livros[1].paginas, 200);
  assert.equal(livros[0].capa, 'https://x/c.jpg');
});

test('página da edição: ISBN, título original e série', () => {
  const html = '<h1>O Nome do Vento (A Crônica do Matador do Rei #1) - The Name of the Wind</h1><p>Patrick Rothfuss</p><div>ISBN-13: 9788599296493</div><div>ISBN-10: 8599296493</div>';
  const d = analisarPagina(html, 'Patrick Rothfuss');
  assert.equal(d.isbn13, '9788599296493');
  assert.equal(d.titulo_original, 'The Name of the Wind');
  assert.equal(d.serie, 'A Crônica do Matador do Rei');
  assert.equal(d.volume, 1);
});

test('arquivo exportado pelo navegador: trecho da página da edição vai junto com o livro', () => {
  const itens = [{ id: 1, rating: 5, type: 1, edition: { edition_id: 11, title: 'O Hobbit', author: 'J. R. R. Tolkien' },
    __pagina: '<h1>O Hobbit - The Hobbit J. R. R. Tolkien</h1>\nISBN-13: 9788595084742' }];
  const { livros } = normalizar(itens);
  assert.equal(livros[0].titulo, 'O Hobbit');
  assert.equal(livros[0].edicao_id, '11');
  const d = analisarPagina(livros[0].pagina_skoob, livros[0].autores[0]);
  assert.equal(d.isbn13, '9788595084742');
  assert.equal(d.titulo_original, 'The Hobbit');
});

test('token do Skoob: id do usuário vem do JWT', () => {
  const corpo = Buffer.from(JSON.stringify({ id: 1234 })).toString('base64url');
  assert.equal(idDoToken(`eyJhbGciOiJIUzI1NiJ9.${corpo}.assinatura`), '1234');
  assert.equal(limparToken('Bearer%20abc'), 'abc');
  assert.equal(idDoToken('lixo'), null);
});
