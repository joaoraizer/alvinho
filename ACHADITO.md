# Achadito 🔎 — assistente de skincare, cabelo e higiene da AchadoCerto

Mascote em forma de lupa que ajuda o cliente a achar o produto certo, sem IA e sem custo por uso. Lê o catálogo pelo feed XML do app Google Merchant da Loja Integrada.

## O que ele faz
- **Pele:** tipo de pele (oleosa, seca, mista, sensível) + objetivo (acne, manchas, hidratação, antissinais, protetor solar, limpeza, olhos) + orçamento. Também monta uma **rotina completa** (limpeza, tratamento, hidratação e protetor), com o total.
- **Cabelo:** frizz, fios danificados, queda, caspa/oleosidade, brilho, proteção térmica, hidratação/cachos.
- **Higiene e saúde bucal:** escovas e fio dental (dentes sensíveis, clareamento, entre os dentes, crianças, família), desodorante (masculino/feminino, não manchar a roupa, pele sensível, proteção forte, formato), barbear/depilação, repelente (adulto ou criança), sabonete e corpo.
- **Presente ou kit:** 3 produtos para ela, ele, criança ou quem ama skincare, dentro do orçamento.
- **Pergunte do seu jeito:** entende frases como "protetor solar pra pele oleosa", "shampoo pra caspa até R$ 50", "desodorante masculino que não mancha" e responde dúvidas comuns (ordem da rotina, protetor solar, vitamina C x retinol, troca de escova, desodorante x antitranspirante, protetor térmico).
- **Cuidados de saúde:** não faz diagnóstico. Em gravidez/amamentação, alergias, dermatites etc., orienta procurar um profissional e oferece opções suaves. Ignora bebidas, casa, pilhas e suplementos.

## Instalação (Loja Integrada → Incluir código HTML → Rodapé → Todas as páginas exceto checkout)
```html
<script>window.ACHADITO_CONFIG = { feedUrl: "https://www.achadocerto.com/xml/e09fe/googlemerchant.xml" };</script>
<script src="https://cdn.jsdelivr.net/gh/joaoraizer/alvinho@main/achadito.js" charset="utf-8" defer></script>
```

## Opções (`window.ACHADITO_CONFIG`)
| Opção | Padrão | O que faz |
|---|---|---|
| `feedUrl` | — | Link do XML do app Google Merchant |
| `storeName` | `AchadoCerto` | Nome da loja nas falas |
| `color` | cor do tema da loja | Cor principal (vazio = mesma do cabeçalho do site) |
| `accent` | `#7ac142` | Verde dos detalhes (cabo da lupa, etiquetas da rotina) |
| `font` | fonte do site | Fonte do texto |
| `side` | `left` | Lado da tela (`left` deixa livre o botão do WhatsApp) |
| `teaserDelay` | `6000` | Tempo até o balão de convite; `0` desliga |

Para abrir por um botão ou banner: `onclick="Achadito.open()"`.

## Ajustes no código
- `TAGS`: palavras do nome do produto que indicam cada benefício (ex.: "anticaspa" → caspa).
- `SKIN_GOALS`, `HAIR`, `BUCAL`, `GIFTS`: o que cada resposta do quiz procura.
- `INTENTS`: palavras que ele reconhece na conversa. `FAQ` e `CARE`: respostas prontas.

## Métricas (GA4)
`achadito_abrir`, `achadito_quiz`, `achadito_recomendacao`, `achadito_rotina`, `achadito_kit`, `achadito_clique_produto`, `achadito_conversa`.
