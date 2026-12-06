# Alvinho 🍷 — assistente de vinhos da All Wines 4U (sem IA)

O Alvinho é um mascote (uma garrafinha de sommelier) que fica no canto do site e ajuda o cliente a escolher vinhos. Ele funciona inteiro no navegador, com regras de harmonização próprias: **sem IA, sem chave de API e sem custo por uso.**

- **Quiz guiado**: harmonizar com um prato, escolher um presente ou achar um vinho para uma ocasião. Ele faz 2 a 4 perguntas (prato, estilo, seco ou suave, orçamento) e mostra 3 vinhos da loja com o motivo de cada sugestão e o botão "Ver vinho".
- **Pergunta do seu jeito**: o cliente escreve, por exemplo, "tinto suave até R$ 50 pra pizza" ou "vinho pra bacalhau". O Alvinho reconhece o prato, a ocasião, o tipo de vinho, seco ou suave e a faixa de preço. Também responde dúvidas comuns: temperatura de serviço, quanto tempo dura aberto, decantar, seco x suave, taninos. Quando não entende, pede para reformular e oferece o quiz.

Ele também faz a verificação de idade (+18), deixa de fora acessórios e vinhos esgotados, mostra de novo as últimas sugestões quando o cliente volta da página do produto e envia eventos ao Google Analytics.

## Estrutura

```
alvinho/
├── public/alvinho.js   → o widget (tudo num arquivo só)
├── public/demo.html    → página de teste
├── src/worker.js       → plano B: repassa o feed XML (só se precisar)
└── wrangler.toml       → configuração do plano B
```

## Instalação na Loja Integrada (mesmo esquema da Achado Certo)

### 1. Gere o link do feed XML
No painel da Loja Integrada: **Soluções > Aplicativos > Google Merchant**. Se ainda não estiver instalado, clique em **Instalar**. Nas configurações do app, escolha anunciar todos os produtos, salve e clique em **Copiar** ao lado do link do XML. Ele tem este formato:

`https://SUALOJA.lojaintegrada.com.br/xml/NUMERO/1/googlemerchant.xml`

Se a loja já manda produtos ao Google Merchant Center, é o mesmo link que está cadastrado lá.

> Não precisa trocar nada no link: o Alvinho tenta primeiro buscar o mesmo caminho pelo domínio da loja (`www.allwines4u.com/xml/...`), o que evita o bloqueio do navegador. Se não funcionar, ele tenta o link original.

### 2. Hospede o alvinho.js
A opção grátis mais simples: o arquivo já está no repositório público joaoraizer/alvinho, servido de graça pelo jsDelivr:

`https://cdn.jsdelivr.net/gh/joaoraizer/alvinho@main/alvinho.js`

Depois de atualizar o arquivo no GitHub, o jsDelivr pode levar até 12 horas para mostrar a nova versão. Para forçar, troque `@main` pelo número de uma versão (tag) nova, como `@v1.1`.

### 3. Cole o código na loja
Crie um novo **código HTML** no painel: Local de publicação **Rodapé**, Página **Todas as páginas**:

```html
<script>
  window.ALVINHO_CONFIG = { feedUrl: "COLE_AQUI_O_LINK_DO_XML" };
</script>
<script src="https://cdn.jsdelivr.net/gh/joaoraizer/alvinho@main/alvinho.js" charset="utf-8" defer></script>
```

Abra o site, clique no Alvinho e faça o quiz: as sugestões devem trazer os vinhos reais da loja. Se aparecer "não consegui consultar a adega", abra o console do navegador (F12) e procure a mensagem `[Alvinho]`.

### Plano B — Worker da Cloudflare (só se o feed não carregar)
Se o domínio da loja não servir o caminho `/xml/...` e o link original for bloqueado, use o Worker gratuito do pacote. Ele busca o feed, guarda em cache por 1 hora e também hospeda o `alvinho.js`:

```bash
npx wrangler login
# edite o wrangler.toml e cole o link do XML em FEED_URL
npx wrangler deploy
```

Aí o código na loja passa a ser:

```html
<script>
  window.ALVINHO_CONFIG = { api: "https://alvinho.SEU-USUARIO.workers.dev" };
</script>
<script src="https://alvinho.SEU-USUARIO.workers.dev/alvinho.js" charset="utf-8" defer></script>
```

## Personalização

Tudo em `window.ALVINHO_CONFIG`:

| Opção | Padrão | O que faz |
|---|---|---|
| `feedUrl` | — | Link do XML do app Google Merchant |
| `api` | — | Endereço do Worker (plano B) |
| `color` | `#7a1f3d` | Cor principal |
| `accent` | `#c9a227` | Cor do detalhe dourado (gravata e tampa) |
| `teaserDelay` | `6000` | Tempo (ms) até o balão "Psiu!" aparecer; `0` desliga |
| `side` | `right` | `left` para ficar do lado esquerdo |
| `storeName` | `All Wines 4U` | Nome da loja nas falas |

Para abrir o Alvinho a partir de um botão ou banner da loja: `onclick="Alvinho.open()"`.

Dentro do `alvinho.js`:
- `PROFILES`: regras de cada prato, ocasião e presente (tipos de vinho, uvas preferidas, corpo ideal e a frase do "Combina porque…").
- `INTENTS`: palavras que o Alvinho reconhece na conversa (ex.: "picanha" → churrasco).
- `FAQ`: respostas prontas para dúvidas comuns. É só acrescentar linhas.

## Como ele entende o catálogo

O feed não traz campos de uva ou país, então o Alvinho tira essas informações do **nome e da categoria** do produto (ex.: "Malbec Reserva Mendoza" → tinto, Malbec, encorpado, Argentina). Quanto mais completos os nomes e as categorias na loja, melhores as sugestões.

## Métricas (GA4)

| Evento | Quando |
|---|---|
| `alvinho_abrir` | O cliente abriu o Alvinho |
| `alvinho_quiz` | Respondeu uma etapa do quiz |
| `alvinho_recomendacao` | Recebeu sugestões |
| `alvinho_clique_produto` | Clicou em "Ver vinho" |
| `alvinho_conversa` | Escreveu uma pergunta |
