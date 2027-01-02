# JSON como cache local

Por padrão, PostgreSQL (`market-simulation-server`) é a fonte autoritativa dos dados. MongoDB pode ser selecionado com `MARKET_DATABASE_DRIVER=mongo`. Os arquivos em `data/` abaixo são um cache local e mantêm compatibilidade com migração e ferramentas existentes; sem um banco configurado no `MarketRepository` (como em testes isolados), ele continua usando JSON diretamente.

| Nome | Descrição | Como os dados são armazenados |
| --- | --- | --- |
| `categories.json` | Categorias persistidas para organizar tickers. | Lista de objetos com `categoryId`, `name`, `description`, `slug`, `active`, `createdAt` e `updatedAt`. Slugs são únicos. |
| `accounts.json` | Contas dos usuários, incluindo identificador, nome de usuário, saldo e permissões. | Lista de objetos. Cada conta tem um `accountId` usado para relacioná-la às posições, ordens e negociações. A chave de API não é salva: somente seu hash (`keyHash`) é persistido. |
| `assets.json` | Cadastro dos tickers negociáveis e seus preços atuais. | Lista com `assetId`, símbolo, nome, descrição, categoria, tipo, moeda de cotação, fonte de dados, status operacional, preço e datas. O ativo padrão mantém `SIM`. |
| `portfolios.json` | Posição de cada conta em cada ativo. | Lista de objetos com `accountId`, `assetId`, quantidade, preço médio de compra e data de atualização. |
| `orders.json` | Registro das ordens enviadas ao simulador e seu resultado. | Lista de objetos, normalmente com status `FILLED`, contendo conta, ativo, lado (`BUY` ou `SELL`), quantidade, preço, total, impacto no preço e datas. |
| `trades.json` | Histórico oficial das negociações executadas. | Lista de objetos com identificadores da negociação e da ordem, conta, usuário, ativo, lado, quantidade, preço, total, impacto e data. É a fonte usada para compor o histórico de negociações. |
| `market-history.json` | Série histórica de preços do ativo ao longo do tempo. | Lista de pontos com ativo, sequência, preço e data/hora. A sequência identifica a ordem dos pontos. |
| `market-events.json` | Eventos simulados que influenciaram o mercado. | Lista de eventos com categoria, título, descrição, impacto percentual e data/hora da ocorrência. |
| `market-state.json` | Estado operacional atual do mercado. | Um único objeto com ativo, preço e sequência atuais, volumes total/de compra/de venda, último evento, previsão do próximo evento e data de atualização. |

## Cache, inicialização e gravação

No ticker ativo, atualizações PostgreSQL recebidas em uma janela de 50 ms são agrupadas em uma única query parametrizada que grava os pontos de histórico, atualiza os preços e, quando necessário, remove pontos antigos. A poda é feita a cada 50 atualizações por ativo; o cache JSON e a memória do ticker continuam limitados aos 50 pontos mais recentes. MongoDB mantém o caminho de gravação existente.

A biblioteca oferece `insertMany` e `updateMany`, mas não um *bulk upsert* para linhas com valores diferentes: `updateMany` aplica o mesmo conjunto de valores a todas as linhas correspondentes. O ticker usa a query SQL parametrizada do repositório PostgreSQL para fazer o lote heterogêneo em uma instrução.

Os arquivos são JSON em UTF-8, formatados com indentação de dois espaços. Os arquivos de registros guardam listas; `market-state.json` guarda um objeto. Quando uma coleção ainda não existe, o servidor usa uma lista vazia como valor inicial; para o estado, usa um objeto.

Na primeira inicialização com um banco, os registros do cache são importados em lotes de até 500 e apenas para chaves naturais ainda ausentes; registros já existentes no banco prevalecem. Um marcador na coleção/tabela `settings` registra a conclusão da importação. Se uma inicialização for interrompida, a próxima confere as chaves já gravadas e continua com as ausentes. Nas inicializações seguintes após o marcador, o cache nunca é reimportado, evitando que dados apagados do banco reapareçam. Leituras usam o banco e atualizam o cache; leituras de ativos reutilizam um cache compartilhado em memória por até cinco segundos, atualizado nas gravações do processo. Gravações atualizam primeiro o banco e depois o JSON. Uma falha no banco é retornada como erro e não usa o cache como fallback.

As gravações JSON validam a estrutura e escrevem em um arquivo temporário antes de substituir o destino por renomeação. As gravações concorrentes são serializadas por arquivo dentro do processo. Essa proteção é individual: a atualização de várias tabelas/coleções ou arquivos não constitui uma transação única.

## Backups e outros arquivos

O diretório `data/backups/` guarda snapshots e cópias de segurança criadas antes de migrações ou restaurações. O backup exportado pela API reúne em um único JSON o estado lido da fonte autoritativa; ao restaurá-lo, as coleções do banco são substituídas, não mescladas, e o cache é atualizado.

`users.bin`, caso esteja presente na pasta `data/`, não faz parte das oito coleções JSON descritas aqui. Os arquivos de backup também não são coleções ativas do simulador.

> `accounts.json` contém dados de contas e hashes de chaves de API. Proteja a pasta `data/` e os backups como dados sensíveis; não publique esses arquivos em repositórios ou hospedagem pública.

---

## Documentação Relacionada

- [Documentação da API REST](api-docs.md)
- [Guia de Instalação e Configuração](instalacao-e-configuracao.md)
- [Mecânica de Simulação do Mercado](mecanica-do-mercado.md)
- [Arquitetura de Cluster e Sincronização](cluster-e-sincronizacao.md)
- [Logs, Auditoria e Backups](backups-e-logs.md)