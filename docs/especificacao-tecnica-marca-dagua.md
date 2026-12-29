# Especificação técnica — marca d’água em arquivos compartilhados

**Sistema:** SCAC — Solução de Compartilhamento de Arquivos Corporativos
**Status:** Especificação para refinamento; ainda depende das decisões listadas em [`decisoes-pendentes-refinamento-backlog-marca-dagua.md`](./decisoes-pendentes-refinamento-backlog-marca-dagua.md)
**Documentos de origem:** [`avaliacao-viabilidade-marca-dagua.md`](./avaliacao-viabilidade-marca-dagua.md) e [`proposta-implementacao-marca-dagua.md`](./proposta-implementacao-marca-dagua.md)
**Base técnica consultada:** código do repositório no branch `main` durante a análise; nenhum código funcional foi alterado nesta especificação.

> **Limite da especificação:** este documento é detalhado para o estado atual do repositório, mas não pode ser considerado “100% fechado” enquanto a política dos formatos não marcados, o tratamento de arquivos legados, as assinaturas/MIP, os limites e as bibliotecas não forem aprovados. As partes condicionais estão identificadas para não transformar hipótese em requisito silencioso.

## 1. Objetivo e resultado esperado

Aplicar uma marca d’água visível no backend, depois do processamento MIP e antes de gravar o objeto que será entregue pelo S3. O MVP recomendado cobre PDF e imagens estáticas aprovadas. A marca não será configurável pelo browser. O arquivo marcado será a versão persistida e compartilhada; falha de transformação não pode causar entrega silenciosa do original.

A implementação deve preservar a criação e aprovação do compartilhamento, expiração, auditoria, consumo/download e envio de notificações. As mudanças devem fechar também os caminhos alternativos que hoje gravam ou associam arquivos sem passar pelo serviço central.

## 2. Situação atual verificada

### Fluxo principal de criação com upload

1. `app/upload/page.tsx` e `components/supervisor/supervisor-upload-form.tsx` enviam `multipart/form-data` para `/api/shares/create`.
2. `app/api/shares/create/route.ts` encaminha o formulário ao backend em `/api/v1/shares/create`.
3. `backend/app/api/v1/routes_shares.py` lê os arquivos e chama `create_share(...)`.
4. `backend/app/services/share_service.py` chama `process_upload_file(...)` (MIP) e grava `mip_result.content_bytes` no S3.
5. Após os uploads, cria `RestrictedFile` e `ShareFile` e faz commit do share. Em falha MIP/S3, o serviço faz rollback e tenta remover chaves S3 já gravadas.
6. **Não há marca d’água atualmente.** O `mime_type` gravado vem do formulário, e a saída MIP é gravada diretamente.

### Formatos que a política MIP trata hoje

Em `backend/app/services/mip_processing_service.py`:

- MIP: `.doc`, `.docx`, `.xls`, `.xlsx`, `.ppt`, `.pptx`, `.pdf`, `.txt`.
- Bypass MIP: `.jpg`, `.jpeg`, `.png`, `.gif`, `.bmp`, `.tiff`, `.webp`, `.mp4`, `.mp3` e `.csv`.
- Bloqueados: `.zip`, `.rar`, `.7z`, `.tar`, `.gz`, `.bz2`, `.xz` e `.z`.
- Formatos fora da lista dependem de `mip_fail_closed`.

A extensão é a base da política MIP atual. A nova transformação deve validar também o conteúdo real e não confiar no MIME declarado pelo browser. A política de MIP não deve ser alterada para acomodar a marca.

### Caminhos que precisam de decisão/cobertura antes da ativação

- `POST /api/v1/files/upload` em `backend/app/api/v1/routes_files.py` cria share e envia os bytes diretamente ao S3, sem chamar `process_upload_file` nem watermark. Existe BFF `app/api/files/upload/route.ts`; não foi localizado consumidor frontend ativo dessa rota na busca realizada, mas deve ser confirmado antes de desativar.
- `POST /api/v1/files/upload-local` grava bytes em disco e cria metadados sem MIP/watermark. A função está descrita como desenvolvimento, mas a rota existe e precisa ser restrita a ambiente local/desenvolvimento.
- `POST /api/v1/files` cria metadados com `key_s3`; `GET /api/v1/files/{id}/presigned-upload` permite envio direto ao S3. Esse caminho não tem uma etapa atual de finalização/processamento no backend.
- `POST /api/v1/shares/` associa `file_ids` existentes diretamente. O `create_share(...)` também aceita `file_ids` e associa os arquivos sem verificar marca. Portanto, arquivos antigos ou enviados por caminho alternativo podem ser compartilhados sem passar pelo pipeline principal.
- `backend/app/api/v1/routes_download.py` usa `RestrictedFile.key_s3` para criar URL pré-assinada de download e para montar ZIP. Se a chave persistida contiver somente a saída aprovada, esses endpoints podem continuar usando a mesma chave; se for adicionado estado de watermark, devem rejeitar arquivo `legacy`, `pending` ou desconhecido.

### Configuração, modelo e migrations

- `backend/app/core/config.py` tem `max_upload_size_bytes = 524_288_000` (500 MiB) e `mip_processing_timeout_seconds = 120`; não há limite específico para PDF/imagem.
- `backend/app/models/restricted_file.py` já tem `checksum`, mas os caminhos principais de upload não o preenchem. O significado/algoritmo esperado precisa ser confirmado antes de reaproveitá-lo.
- `backend/app/schemas/file_schema.py` expõe `checksum`; não existe estado de watermark.
- `backend/app/main.py` comenta que a criação de schema é gerenciada externamente. `backend/entrypoint.sh` tem `alembic upgrade heads` comentado. Não assumir que uma migration nova será aplicada automaticamente no deploy.
- `backend/requirements.txt` contém dependências fixadas e está codificado em UTF-16LE com finais de linha CRLF; o `backend/Dockerfile` monta wheels em imagem Python 3.14. Pillow/PyMuPDF não estão na lista consultada. Validar disponibilidade/licença/compatibilidade antes de adicioná-los; preservar a codificação do arquivo ao alterá-lo para não reescrever o manifest inadvertidamente. Só alterar o Dockerfile se o pacote escolhido exigir dependência de sistema/runtime.

## 3. Escopo base recomendado

### Incluído

- Marca visível aplicada no backend.
- PDF em todas as páginas.
- Imagens estáticas `.jpg`, `.jpeg`, `.png`, `.bmp`, `.tiff` e `.webp`, depois de prototipar os recursos reais da biblioteca.
- Pipeline principal MIP → watermark → S3 → persistência.
- Estado/versão de transformação para distinguir arquivos conformes de arquivos legados, caso aprovado.
- Tratamento fail-closed, rollback, limites, logging/auditoria segura e cobertura de todas as rotas que possam criar/associar arquivos compartilháveis.
- Atualização de avisos e mensagens de erro nas duas experiências frontend que usam `/api/shares/create`, se Produto aprovar comunicação ao usuário.

### Fora do MVP recomendado

- DOC/DOCX, XLS/XLSX, PPT/PPTX, TXT, CSV, GIF (inclusive animação), MP4, MP3, compactados, marca invisível/forense, alteração retroativa em massa, editor de texto/layout e cópia de original acessível.
- Processamento assíncrono. Só incluir fila/status se o benchmark demonstrar que o request síncrono não atende ao SLA.

### Regra de formatos não cobertos

A aceitação sem watermark é uma decisão de Produto e Segurança, não um efeito colateral de “não suportado”. Para o default seguro deste documento, formato fora do escopo não pode ser tratado como marcado nem seguir em compartilhamento externo obrigatório; deve ser recusado com erro claro até aprovação de exceção. Manter a política histórica só é aceitável se a exceção for explícita e comunicada.

## 4. Arquitetura alvo

```text
Frontend de upload
  → BFF /api/shares/create (sem parâmetros de watermark controlados pelo cliente)
  → FastAPI /api/v1/shares/create
  → validação de política/limites
  → process_upload_file(...) [MIP atual]
  → watermark_service [somente formatos elegíveis]
  → put_object(S3) com bytes finais
  → RestrictedFile + ShareFile + Share: commit único
  → aprovação/expiração/download existentes, apontando para a chave final
```

Para anexos `file_ids`, upload legado e upload pré-assinado, o backend precisa exigir um estado verificado. O default recomendado é: arquivos legados/desconhecidos não podem ser anexados a novo share; devem ser reenviados pelo fluxo protegido ou processados por um fluxo explícito antes da associação. Não migrar/reprocessar arquivos antigos em massa no MVP.

### Ordem e invariantes

1. Validar nome seguro, tamanho de bytes e elegibilidade de política antes de invocar o transformador. O serviço deve detectar/parsear o conteúdo real e compará-lo com extensão e MIME declarado; extensão/MIME do browser não são prova do conteúdo.
2. Executar MIP existente quando o caminho atual o exige; preservar comportamento e erros MIP. Para imagens atualmente em bypass, o watermark ainda é executado.
3. Aplicar watermark aos bytes retornados pelo MIP. Não remover nem alterar proteção/classificação MIP para facilitar a transformação.
4. Persistir somente os bytes finais aprovados. `ContentType` do objeto e `RestrictedFile.mime_type` devem corresponder ao formato realmente validado/produzido, não ao valor não confiável do formulário.
5. Persistir estado de processamento e checksum final, conforme contrato decidido. Não marcar estado `applied` antes do `put_object` bem-sucedido.
6. Manter commit do share/arquivos/vínculos somente depois de todas as operações de armazenamento requeridas.
7. Em qualquer erro de watermark, executar rollback e remover todas as chaves S3 criadas nessa tentativa; não devolver URL/chave do original. Registrar falha sem bytes, tokens ou dados pessoais adicionais.
8. Download externo e ZIP devem usar apenas arquivo em estado `applied` ou um status `not_required` que corresponda a formato explicitamente permitido pela política. Negar `legacy`, `pending`, `failed` ou estado nulo/desconhecido quando a regra exigir watermark.

### Interface do serviço a implementar

Novo módulo `backend/app/services/watermark_service.py` deve expor uma API interna tipada equivalente a:

```text
apply_watermark(filename, content_bytes, declared_content_type, policy) -> WatermarkResult
```

`WatermarkResult` deve conter, no mínimo: bytes finais, tipo MIME/format final, estado (`applied` ou `not_required` somente se permitido), versão da política e hash dos bytes finais. O serviço deve lançar exceções próprias e tipadas para formato não elegível/fora de política, arquivo inválido/protegido, limite excedido e falha interna. A exceção não deve conter bytes nem imprimir conteúdo do arquivo.

O módulo deve separar seleção de formato de transformação; validar assinatura/magic bytes ou parsing real adequado ao formato; aplicar limites antes de decodificação custosa; fechar recursos; e transformar uma única vez por tentativa. Não afirmar exatamente-once entre requests sem um idempotency key durável. Se o negócio exigir retry idempotente, abrir história explícita de idempotência do share; uma transformação determinística sozinha não impede shares duplicados.

## 5. Política técnica por formato (baseline sujeito a decisão)

| Formato | Operação | Condições e falhas |
|---|---|---|
| PDF | Inserir texto em todas as páginas, usando geometria/orientação da página; preservar páginas e conteúdo tanto quanto a biblioteca permitir. | Rejeitar inválido, criptografado ou não processável. PDF assinado precisa da decisão D-06, pois a alteração pode invalidar assinatura. Limitar número de páginas, bytes e duração antes de liberar para produção. |
| JPEG | Corrigir orientação EXIF antes da composição e salvar em formato compatível. | Definir preservação/perda de EXIF e perfil de cor; validar qualidade, transparência não aplicável e resultado em orientações diferentes. |
| PNG | Compor preservando transparência/canal alpha. | Verificar dimensões e número total de pixels; preservar perfil de cor aprovado. |
| BMP | Compor e serializar em BMP, se a biblioteca/runtime aprovar. | Confirmar suporte e tamanho final; não converter silenciosamente para outro formato. |
| TIFF | MVP somente após definir se é aceito um frame/página ou TIFF multipágina. | Rejeitar multipágina até haver regra e teste explícitos; limitar resolução e memória. |
| WebP | Compor e salvar WebP estático. | Rejeitar conteúdo animado; definir comportamento para alpha e preservar extensão/MIME coerentes. |
| GIF / Office / TXT / CSV / MP4 / MP3 / compactados | Fora do transformador MVP. | Não declarar como marcado; rejeitar no fluxo obrigatório ou seguir apenas exceção formal de política. Compactados permanecem bloqueados conforme regra atual. |

PyMuPDF e Pillow são candidatos, não dependências aprovadas. A decisão deve considerar licença para uso proprietário, CVEs, disponibilidade em Python 3.14, JFrog, imagem container e fidelidade em arquivos representativos.

## 6. Estado, checksum e auditoria

### Estado persistido recomendado

Para impedir que arquivos antigos ou enviados por caminho alternativo sejam confundidos com arquivos processados, adicionar estado controlado no modelo de arquivo. Valores de referência para refinamento:

- `applied`: watermark executado e objeto final confirmado.
- `not_required`: somente para formato que a política explicitamente autoriza sem marca.
- `legacy`: arquivo anterior à ativação, não verificado para a política nova.
- `pending`/`failed`: estado transitório ou falha; nunca elegível a download externo.

Guardar também a versão da política aplicada (ex.: `watermark_policy_version`). O valor de status deve ser escrito pelo backend, não aceito como campo de cliente. Antes de migrar, confirmar se nomes/tipos cabem nas convenções do DB externo.

O modelo já tem `checksum`; confirmar contrato e serialização atuais e, se compatível, armazenar SHA-256 dos bytes finais (não do original). Não criar coluna redundante sem necessidade. Se for obrigatório distinguir hash original e hash final, aprovar finalidade e retenção antes de armazenar os dois.

### Auditoria

Usar o mecanismo existente `log_event` com eventos ou detalhes estruturados para sucesso/falha; incluir somente identificadores técnicos mínimos, formato validado, versão, estado, duração e código de falha. Não registrar bytes, conteúdo extraído, tokens MIP, URL pré-assinada, nem acrescentar nome/e-mail do destinatário à marca. As rotas atuais já têm logging/auditoria com seus próprios campos; alterações desta feature não devem ampliar exposição de dados.

## 7. Especificação arquivo a arquivo

### Obrigatórios para o desenho recomendado

| Arquivo | Ação | Alteração específica |
|---|---|---|
| `backend/app/services/watermark_service.py` | **Criar** | Implementar `WatermarkResult`, exceções tipadas, dispatch por formato validado, aplicação PDF/imagens, limites, cálculo do hash final e testes unitários. Receber configuração aprovada do backend; não aceitar opções privilegiadas do cliente. |
| `backend/app/services/share_service.py` | **Alterar** | No loop `new_uploads`, manter `process_upload_file(...)` e executar watermark imediatamente depois e antes de `put_object(...)`. Usar bytes e MIME finais; preencher checksum/estado. Adicionar exceção de watermark ao bloco transacional, executar rollback, limpar chaves S3 parciais e auditoria segura. Para `file_ids`, rejeitar `legacy`/sem estado ou assegurar transformação aprovada antes de criar vínculo; não associar silenciosamente arquivo não conforme. |
| `backend/app/core/config.py` | **Alterar** | Adicionar configurações validadas para ativação, texto/versão da política, formatos permitidos e limites (bytes, páginas, pixels e timeout). Não fixar texto, opacidade ou limites arbitrários sem decisão/aprovação. Em ambiente com política obrigatória, configuração ausente/desligada não pode virar fallback para original. |
| `backend/app/api/v1/routes_shares.py` | **Alterar** | Mapear exceções de watermark para códigos/status HTTP estáveis no endpoint `/create`; garantir que falha não dispare aprovação/notificação de sucesso. No endpoint `/` que aceita `file_ids`, impedir associação de arquivo elegível sem estado conforme. Não aceitar campo de watermark vindo do payload como autoridade. |
| `backend/app/api/v1/routes_files.py` | **Alterar/restringir** | Tratar `POST /upload` (atualmente envia bytes diretos), `POST /upload-local`, `POST /` (metadados), `GET /{id}/presigned-upload` e `GET /{id}/presigned-download`. Retirar ou restringir caminho legado sem consumidor; se mantido, usar pipeline comum antes de criar arquivo compartilhável. Limitar `/upload-local` a desenvolvimento. Upload pré-assinado precisa de finalização server-side antes de o arquivo tornar-se compartilhável; se essa etapa não for implementada no MVP, desabilitar essa capacidade para arquivos compartilháveis. Não expor/download de estado não conforme. |
| `backend/app/models/restricted_file.py` | **Alterar se aprovada a persistência** | Incluir estado de watermark e versão da política. Usar `checksum` existente como SHA-256 da saída somente se o contrato atual for confirmado. Campos são sempre derivados no servidor. |
| `backend/alembic/versions/<revision>_add_watermark_metadata.py` | **Criar se o modelo mudar** | Migration aditiva para novos metadados; definir status `legacy` para registros já existentes, sem fingir que foram marcados. Incluir downgrade apenas se compatível com política de dados. Coordenar aplicação com o proprietário do DB/deploydb: `entrypoint.sh` não executa Alembic atualmente (comando comentado). |
| `backend/requirements.txt` | **Alterar após aprovação** | Fixar versões aprovadas das bibliotecas PDF/imagem; resolver pelo registry usado pelo projeto. Não adicionar dependência antes de validar licença/runtime/Python 3.14. |
| `backend/Dockerfile` | **Alterar somente se necessário** | Atualizar builder/runtime com dependências do sistema estritamente necessárias ao pacote selecionado. Validar build da imagem final e não instalar ferramentas temporárias no estágio runtime. Se wheels funcionarem sem dependências OS adicionais, não alterar. |

### Mudanças condicionais na experiência/contratos

| Arquivo | Quando alterar | Alteração específica |
|---|---|---|
| `app/upload/page.tsx` | Se Produto aprovar aviso/erro específico | Exibir antes do envio que PDF/imagens elegíveis serão transformados; traduzir códigos de watermark para mensagens acionáveis; manter o fluxo MIP e reenvio com token sem descartar o formulário após erro recuperável. Não oferecer opção para ignorar a marca. |
| `components/supervisor/supervisor-upload-form.tsx` | Se o supervisor continuar usando esse formulário para uploads | Replicar aviso e tratamento de erro do upload principal, pois ele também envia para `/api/shares/create`. |
| `app/api/shares/create/route.ts` | Só se o contrato de resposta/erro exigir ajuste | Hoje é proxy multipart para FastAPI; manter bytes/opções sem transformação no Next. Não deve fazer watermark no browser nem permitir override de texto/status. |
| `app/api/files/upload/route.ts` | Se a rota legada for desativada ou mudar de contrato | É BFF para `/v1/files/upload`; confirmar se há consumidor real antes de remover/desabilitar e manter resposta compatível apenas se ainda necessária. A busca no repositório não encontrou consumidor ativo além da própria rota. |
| `backend/app/schemas/file_schema.py` | Só se estado/checksum precisar ser exposto em API administrativa | Adicionar campos de leitura com tipos restritos; nunca aceitar do cliente os campos de estado/versão como escrita. Pode permanecer inalterado se metadados forem internos. |
| `backend/app/services/s3_service.py` | Se houver reprocessamento server-side de objetos existentes | Usar leitura segura do objeto existente e gravação da saída sob nova chave; preservar rollback. O serviço já contém helpers de leitura/URL, mas reprocessamento legado não faz parte do default do MVP. |
| `backend/app/api/v1/routes_download.py` | Se houver estado persistido ou chave de derivados separada | Validar status antes de gerar URL/ZIP; garantir que o download externo usa somente chave marcada. Se o arquivo persistido já é a saída final e não há estado novo, não mudar a lógica de download; adicionar testes de regressão. |

### Arquivos que não devem mudar sem necessidade comprovada

- `backend/app/services/mip_processing_service.py`: preservar a política/ordem existente; ajustar somente se a matriz aprovada exigir classificação comum e teste demonstrar necessidade. A marca entra depois do resultado MIP.
- `app/api/shares/create/route.ts`: é um proxy fino; não adicionar processamento client-side nem campos de configuração privilegiados.
- `backend/app/main.py`: os routers já são montados; não é necessário registrar novo router para um serviço interno.
- `backend/app/models/share.py` e `backend/app/models/share_file.py`: sem mudança prevista, salvo se o desenho aprovado exigir status de processamento por share/arquivo em vez de por arquivo.

## 8. Erros e contrato HTTP

Criar códigos estáveis para erros da transformação e mantê-los na forma de resposta já normalizada pelo BFF. Nomes sugeridos para refinamento:

- `WATERMARK_UNSUPPORTED_FORMAT`: formato fora da política aprovada.
- `WATERMARK_INVALID_FILE`: bytes/extensão incompatíveis, arquivo corrompido ou não processável.
- `WATERMARK_LIMIT_EXCEEDED`: limite de bytes/páginas/pixels/tempo aprovado excedido.
- `WATERMARK_SIGNATURE_NOT_SUPPORTED`: PDF assinado ou protegido incompatível com a decisão.
- `WATERMARK_PROCESSING_FAILED`: falha inesperada no transformador; nunca incluir stack/bytes na resposta.
- `WATERMARK_LEGACY_NOT_VERIFIED`: arquivo antigo/desconhecido associado por `file_ids`.

Usar `4xx` para rejeições determinísticas de política/entrada e erro temporário de serviço (`5xx`) apenas quando retry for seguro. Confirmar status concretos ao alinhar com o tratamento atual em `routes_shares.py`, `app/upload/page.tsx` e `SupervisorUploadForm`. Nunca devolver sucesso parcial quando um arquivo de um share em lote falhar.

## 9. Cobertura de testes e critérios de aceite

### Novo arquivo de teste

`backend/tests/test_watermark_service.py` — criar testes unitários com PDFs e imagens sintéticos/pequenos, sem documentos corporativos reais:

- marca aparece em cada página PDF;
- JPEG com orientação EXIF, PNG com transparência, WebP/BMP/TIFF conforme a matriz aprovada;
- extensão/MIME mentirosos ou conteúdo inválido são recusados;
- GIF animado, multipágina TIFF, PDF protegido/assinado seguem política explícita;
- limites de páginas/pixels/bytes/tempo;
- erros tipados, fechamento de recursos, hash da saída e ausência de log de bytes;
- transformação não é chamada para formato fora do escopo permitido.

### Testes existentes a ampliar

| Arquivo | Cobertura adicional |
|---|---|
| `backend/tests/test_share_service.py` | Verificar ordem MIP → watermark → S3; confirmar que S3 recebe bytes finais; testar vários arquivos, rollback completo, limpeza de chaves já enviadas se um arquivo posterior falhar, persistência de status/hash e bloqueio de `file_ids` legados. |
| `backend/tests/test_share_routes.py` | Validar status/código/resposta para erro de watermark; share, aprovação automática, notificações e supervisor não avançam quando o processamento falha. |
| `backend/tests/test_routes_files.py` | Testar que rotas legadas são bloqueadas, restritas a dev ou usam pipeline comum; impedir que upload pré-assinado vire arquivo compartilhável sem finalização/estado conforme. |
| `backend/tests/test_routes_download.py` | Provar que download pré-assinado e ZIP recusam `legacy`/`pending`/`failed` quando exigido; download aprovado serve os bytes da chave final marcada. |
| `backend/tests/test_share_s3_e2e.py` | Opcional em ambiente AWS de integração: confirmar conteúdo/metadados da saída armazenada e limpeza pós-cancelamento; manter marcado como teste de integração com credenciais reais opcionais. |
| Frontend existente | Testar/renderizar mensagens para erros de watermark nas duas superfícies de upload, se houver alteração de UI. |

### Critérios de aceite do MVP

- PDF e imagens elegíveis submetidos por cada caminho suportado chegam ao S3 somente depois da transformação aprovada.
- Bytes gravados, tamanho, MIME, checksum e estado descrevem a saída final, não o upload bruto.
- Falha em qualquer arquivo do lote impede a criação/ativação do share e não deixa objeto S3 órfão conhecido.
- Nenhuma rota ativa de criação/associação/download pode servir arquivo elegível sem estado de conformidade; arquivos legados sem verificação são bloqueados ou passam por fluxo de remarcação aprovado.
- MIP, autenticação delegada, aprovação, expiração, notificação, auditoria e download continuam funcionando para os casos autorizados.
- Limites e desempenho são medidos e aprovados; erro não revela conteúdo, token ou stack.
- Política de formatos fora do MVP e PDFs assinados/protegidos está publicada e refletida em mensagens.
- Dependências/licença/container e processo de migration, caso exista, foram aprovados.

## 10. Plano de implementação recomendado

1. **Fechar D-01 a D-08:** aprovar matriz de formatos, conteúdo/layout, originals, PDF/MIP, erro fail-closed e metadados.
2. **Spike técnico:** validar bibliotecas/licenças em Python 3.14 e imagem Docker; gerar fixtures sintéticas; medir p95, CPU/memória, páginas/pixels e impacto em uploads concorrentes.
3. **Implementar serviço e testes unitários:** sem integração S3 até validar os formatos e resultados visuais.
4. **Integrar `share_service.py`:** preservar MIP → watermark → S3 e rollback de todos os itens do lote.
5. **Fechar bypasses:** decidir e implementar tratamento para `/files/upload`, `/upload-local`, metadados/presigned upload, associações `file_ids` e downloads; migrar estado legado como `legacy`, caso aprovado.
6. **Atualizar mensagens frontend:** somente depois de fixar códigos e conteúdo de comunicação.
7. **Executar testes de backend e integração:** unitários, rotas, transação, downloads e testes opcionais de S3.
8. **Ativar gradualmente:** ambiente não produtivo, métricas sem conteúdo sensível, aprovação operacional e rollback que não reexponha originais.

## 11. Estimativa e dependências de planejamento

A avaliação original registra 25–39 pessoa-dias, enquanto a proposta atribui 1 dia a cada uma das dez histórias e soma 10 dias. A cobertura real inclui rotas legacy/presigned, estado de arquivos antigos, migration externa potencial, compatibilidade Python 3.14, benchmark e decisões de política, portanto a estimativa atual não é suficientemente consistente para compromisso. Reestimar WTR-01…WTR-10 após o spike e depois de decidir se as rotas legadas serão retiradas ou integradas; estimar aprovação externa e prazo de calendário separadamente.
