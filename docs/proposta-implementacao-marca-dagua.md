# Elaborar proposta de implementação da marca d'água

**Sistema:** SCAC — Solução de Compartilhamento de Arquivos Corporativos
**Tipo:** Proposta técnica e backlog inicial
**Status:** Proposta para refinamento e priorização
**Documento relacionado:** [`avaliacao-viabilidade-marca-dagua.md`](./avaliacao-viabilidade-marca-dagua.md)

## Descrição

Consolidar os resultados do discovery em uma proposta técnica de implementação de marca d'água, contemplando arquitetura, impactos, estimativas de esforço, riscos, dependências e histórias iniciais para planejamento do backlog.

## Resumo executivo

Propõe-se implementar marca d'água **visível e obrigatória no backend**, inicialmente em **PDF e imagens estáticas**, no caminho de criação de compartilhamentos. O processamento será aplicado depois do MIP e antes do envio da versão compartilhável ao S3. A primeira entrega não transforma Office, vídeo, áudio, arquivos compactados nem adiciona marca invisível.

O escopo deve ser ativado somente depois da aprovação das regras de conteúdo da marca, política de originais e comportamento em caso de falha. A estimativa preliminar é de **25 a 39 pessoa-dias de desenvolvimento**, mais validação/aprovação de Segurança, privacidade, MIP e operação. A faixa não inclui prazo de calendário nem esforço de terceiros.

## Objetivos

- Identificar visualmente arquivos compartilhados e apoiar rastreabilidade.
- Garantir que a transformação ocorra no servidor e seja aplicada à versão entregue.
- Preservar o fluxo existente de MIP, aprovação, expiração e entrega pelo S3.
- Evitar que falhas ou rotas alternativas permitam a entrega desprotegida quando a marca for obrigatória.
- Medir o impacto no tempo de upload e na qualidade dos arquivos.

## Escopo proposto

### Incluído na primeira versão

- Marca textual visível, com conteúdo e layout configuráveis pelo backend.
- PDF: marca em todas as páginas.
- Imagens estáticas: JPEG, PNG, BMP, TIFF e WebP, sujeitas à validação de biblioteca e suporte de formato.
- Integração no fluxo principal de upload/compartilhamento do backend.
- Limites de entrada, erros controlados, logging sem conteúdo do arquivo e testes automatizados.
- Definição do comportamento fail-closed quando o formato elegível não puder ser marcado.

### Fora do escopo inicial

- DOC/DOCX, XLS/XLSX, PPT/PPTX e TXT.
- GIF animado, salvo decisão explícita após protótipo e teste de todos os frames.
- MP4, MP3 e outros formatos de áudio/vídeo.
- Marca invisível, marca forense ou resistência a edição/recompressão.
- Interface para cada usuário customizar texto, posição ou opacidade.
- Marca em arquivos já armazenados; a proposta cobre novos uploads. Backfill exigiria iniciativa e análise de risco separadas.

> A lista acima é proposta de escopo, não uma afirmação de suporte já existente. A política de formatos deve ser cruzada com os validadores do frontend, endpoints ativos e configuração MIP durante o refinamento.

## Arquitetura proposta

```text
Frontend Next.js
  → BFF /api/shares/create
  → API FastAPI / criação do share
  → validação de formato e política
  → processamento MIP existente
  → serviço central de marca d'água (PDF/imagem)
  → gravação da versão marcada no S3
  → persistência de metadados e vínculo do share
  → aprovação / download existentes
```

### Regras arquiteturais

1. Aplicar MIP antes da transformação visual. Não contornar, remover ou alterar o comportamento de proteção MIP para acomodar a marca.
2. Transformar os bytes no backend antes do `put_object` no S3, no fluxo central de `backend/app/services/share_service.py`.
3. Centralizar seleção de formato e geração em serviço dedicado, sugestão: `backend/app/services/watermark_service.py`.
4. Os downloads existentes devem continuar apontando para a chave da versão marcada. Não criar caminho de entrega do original sem autorização explícita.
5. Usar o conteúdo da marca configurado em servidor. Se houver dado individual para rastreio, preferir um identificador opaco do compartilhamento e exigir aprovação de privacidade antes de incluir e-mail/nome.
6. Se a marca obrigatória falhar, não enviar o original como fallback silencioso. Retornar erro controlado, reverter o share e limpar uploads S3 parciais conforme o padrão atual.
7. Tornar o processamento idempotente: não marcar de novo a mesma versão em tentativas/reprocessamentos.
8. Registrar estado/versão e checksum da saída se isso for útil à auditoria e aprovado pela equipe de dados. Não guardar tokens nem conteúdo do documento em logs.

### Política sugerida por tipo

| Tipo | Comportamento inicial |
|---|---|
| PDF válido | Aplicar marca em todas as páginas e armazenar a saída marcada. |
| Imagem estática suportada | Corrigir orientação quando necessário, compor a marca e armazenar a saída marcada. |
| PDF/imagem corrompido, criptografado ou não processável | Bloquear o upload com mensagem clara; não fazer fallback para o original. Refinar exceções com Segurança/MIP. |
| Office, áudio, vídeo, GIF animado e outros não incluídos | Preservar política atual de aceitação/bloqueio; não afirmar que estão marcados. Para compartilhamento externo, a decisão de permitir sem marca deve ser de produto e segurança. |
| Arquivo compacto | Manter bloqueio existente. |

## Arquivos e áreas de código

### Alterações prováveis no backend

- `backend/app/services/share_service.py` — invocar o serviço de watermark depois de `process_upload_file(...)` e antes do envio ao S3; preservar tratamento transacional e remoção de objetos em caso de erro.
- `backend/app/services/watermark_service.py` — novo serviço para validação e marcação por formato, limites, idempotência e retorno dos bytes/resultado.
- `backend/app/core/config.py` — configuração da política e parâmetros aprovados (habilitado, formatos, conteúdo/layout, limites, timeout e comportamento de falha).
- `backend/requirements.txt` e arquivos de container/build aplicáveis — dependências Python e/ou bibliotecas de sistema aprovadas.
- `backend/app/models/restricted_file.py` e migração de banco, se o desenho final precisar persistir `watermark_applied`, versão da política ou checksum.
- Schemas e respostas da API, somente se for necessário expor estado da transformação ao frontend ou painel administrativo.

### Revisões de cobertura e interface

- `backend/app/api/v1/routes_files.py` — verificar upload alternativo (`/files/upload`, `/files/upload-local` e demais rotas). Cada caminho ativo que possa gerar arquivo entregável deve aplicar o serviço comum ou ser restringido.
- `backend/app/api/v1/routes_shares.py` e `app/api/shares/create/route.ts` — confirmar contrato de upload e retorno de erros; aceitar apenas campos aprovados, sem permitir ao cliente controlar dados privilegiados da marca.
- `app/upload/page.tsx` e componentes de upload — apresentar que PDF/imagens serão transformados e exibir erro/progresso, caso a latência observada justifique. Se a regra for automática e uniforme, não precisa haver controle de personalização.
- Testes em `backend/tests/` e testes frontend existentes — cobrir o serviço e jornada do usuário.

Os caminhos acima devem ser confirmados no refinamento com busca de rotas/callers. Não se deve presumir que um arquivo listado continua ativo sem verificar seu uso.

## Dependências e decisões necessárias

### Aprovações de negócio, segurança e privacidade

- Texto final e finalidade da marca; se ela identifica classificação (ex.: “CONFIDENCIAL”) ou condição de compartilhamento (ex.: “COMPARTILHAMENTO EXTERNO”).
- Posição, tamanho, transparência e contraste, assegurando leitura sem ocultar conteúdo.
- Se pode conter ID de share, nome ou e-mail. Recomendação: começar sem dado pessoal; usar identificador opaco apenas se a necessidade de rastreio for aprovada.
- Se o original será preservado. Recomendação inicial: armazenar e entregar somente a versão marcada; se preservado, manter chave e permissão segregadas e nunca expor o original pela URL de download externa.
- Política para formatos aceitos que não recebem marca nesta fase.
- Política para PDF assinado digitalmente, PDF criptografado ou conteúdo com proteção MIP incompatível. A marca pode invalidar assinaturas.
- Retenção e acesso a registros de auditoria.

### Dependências técnicas

- Aprovação e instalação de uma biblioteca PDF (candidata para avaliação: PyMuPDF) e uma biblioteca de imagem (candidata: Pillow), incluindo licenças, CVEs, suporte no ambiente de produção e dependências de sistema.
- Compatibilidade com imagem de container e recursos de CPU/memória disponíveis.
- Amostras representativas e não sensíveis para teste, incluindo PDFs com várias páginas, rotação, transparência e imagens grandes.
- Confirmação do comportamento do MIP e do endpoint/serviço de classificação em arquivos elegíveis.
- Migração de banco apenas se os metadados novos forem necessários e aceitos.
- Revisão operacional de métricas, logs, alertas, limites e suporte aos erros apresentados.

## Estimativa preliminar

Estimativas em **pessoa-dias**, considerando um desenvolvedor familiarizado com o repositório, teste automatizado e escopo limitado a PDF + imagens estáticas. As faixas incluem implementação e validação técnica da história; não incluem espera por aprovação, cerimônias, implantação corporativa ou desenvolvimento das ferramentas de MIP/S3.

| ID | História | Estimativa | Dependências |
|---|---|---:|---|
| WTR-01 | Aprovar política, formatos e texto da marca | 2–3 d | Produto, Segurança, Privacidade e MIP |
| WTR-02 | Criar serviço central e configurações de watermark | 3–4 d | WTR-01; escolha de bibliotecas |
| WTR-03 | Aplicar marca visível em PDF | 3–5 d | WTR-02; amostras e política de assinatura/criptografia |
| WTR-04 | Aplicar marca visível em imagens estáticas | 3–5 d | WTR-02; definição de formatos e metadados |
| WTR-05 | Integrar MIP → marca → S3 com rollback e idempotência | 3–5 d | WTR-03, WTR-04 |
| WTR-06 | Garantir cobertura dos endpoints e contratos de upload | 2–4 d | WTR-05; inventário de rotas ativas |
| WTR-07 | Registrar estado de processamento e auditoria | 2–4 d | WTR-01, WTR-05; decisão de persistência |
| WTR-08 | Informar transformação e falhas na jornada de upload | 1–3 d | WTR-05; decisão sobre feedback visual |
| WTR-09 | Testar limites, segurança, qualidade e desempenho | 4–6 d | WTR-03 a WTR-08; amostras e ambiente de teste |
| WTR-10 | Ativar gradualmente, observar métricas e preparar rollback | 2–3 d | WTR-09; aprovação operacional |
| **Total preliminar** | **MVP PDF + imagens estáticas** | **25–42 d** | Inclui tarefas paralelizáveis; estimativa deve ser recalibrada no refinamento |

**Nota de estimativa:** o total das faixas das histórias resulta em **25–42 pessoa-dias** (soma simples dos mínimos e máximos). Uma descoberta de incompatibilidade de MIP, dependência de conversão ou necessidade de preservar arquivos originais pode aumentar o esforço.

A estimativa é ordem de grandeza, não compromisso. Para refiná-la, confirmar tamanho/volume máximo, concorrência, limites de latência, ambiente do worker/container, padrão de testes e política de formatos não marcáveis.

## Backlog inicial — histórias e critérios de aceite

### WTR-01 — Definir política e conteúdo da marca

**História:** Como responsável pelo produto e segurança, quero definir o conteúdo e as regras da marca d'água para que a saída atenda às políticas de classificação, compartilhamento e privacidade.

**Descrição:** Decidir texto, posição, opacidade, formatos cobertos, identificadores permitidos, regra para arquivos não suportados, originais, assinatura digital e erro de transformação.

**Aceite:**
- Texto/layout e formatos da primeira fase aprovados por Produto e Segurança.
- Uso de identificador pessoal aprovado ou explicitamente descartado por Privacidade.
- Política de PDF assinado/criptografado e de MIP documentada.
- Matriz de comportamento por extensão publicada e testável.

**Estimativa:** 2–3 pessoa-dias.  **Bloqueia:** WTR-02, WTR-03, WTR-04.

### WTR-02 — Implementar serviço central de watermark e configuração

**História:** Como sistema, quero um serviço de transformação centralizado e configurável para aplicar uma política consistente sem duplicar código entre endpoints.

**Descrição:** Criar módulo de serviço, interface de entrada/saída, validação por conteúdo/extensão/MIME, limites de tamanho e processamento, configuração de parâmetros e erros tipados. Avaliar e aprovar bibliotecas/licenças antes da adoção.

**Aceite:**
- Serviço seleciona a implementação apenas para formatos explicitamente permitidos.
- Formato desconhecido não é tratado como marcado.
- Limites e falhas são controlados e não registram conteúdo/tokens.
- Configuração padrão não permite fallback silencioso para arquivo sem marca.
- Testes unitários cobrem entradas inválidas e falhas.

**Estimativa:** 3–4 pessoa-dias.  **Dependência:** WTR-01.

### WTR-03 — Marcar PDFs

**História:** Como remetente, quero que PDFs compartilhados recebam a marca em todas as páginas para identificar visualmente a condição de compartilhamento.

**Descrição:** Aplicar texto aprovado em cada página, respeitando rotação, dimensões e legibilidade; tratar arquivo corrompido, protegido e assinado segundo WTR-01.

**Aceite:**
- Todas as páginas de PDF elegível recebem a marca aprovada.
- PDF sem suporte, corrompido ou protegido segue a política definida, sem ser entregue sem marca.
- Saída abre corretamente nos leitores aprovados e conserva conteúdo não relacionado dentro dos limites conhecidos.
- Assinaturas digitais recebem o tratamento previamente aprovado e documentado.

**Estimativa:** 3–5 pessoa-dias.  **Dependência:** WTR-02.

### WTR-04 — Marcar imagens estáticas

**História:** Como remetente, quero que imagens estáticas compartilhadas recebam uma marca visível sem prejudicar sua leitura.

**Descrição:** Compor a marca em formatos aprovados, corrigir orientação EXIF antes do processamento e definir formato de saída, metadados, transparência, perfis de cor e limites de dimensão.

**Aceite:**
- Formatos aprovados recebem marca legível em tamanhos e proporções de teste.
- Orientação e transparência são tratadas sem rotação indevida ou fundo inesperado.
- GIF animado é recusado ou processado segundo decisão explícita, nunca marcado parcialmente sem aviso.
- Imagens corrompidas ou acima dos limites seguem erro controlado.

**Estimativa:** 3–5 pessoa-dias.  **Dependência:** WTR-02.

### WTR-05 — Integrar processamento ao fluxo central de compartilhamento

**História:** Como sistema, quero transformar o arquivo após MIP e antes do S3 para garantir que a versão disponibilizada pelo compartilhamento seja a marcada.

**Descrição:** Integrar o serviço no fluxo de `share_service.py`, manter a transação existente, tratar uploads de vários arquivos, rollback e limpeza de objetos parciais. Aplicar idempotência para tentativas repetidas.

**Aceite:**
- Ordem confirmada: MIP → watermark → S3 → persistência.
- Arquivo armazenado/entregue é a versão marcada para formatos da primeira fase.
- Falha em um arquivo não deixa share parcialmente ativo nem objetos órfãos.
- Retry não aplica a marca duas vezes.
- MIP e caminhos de aprovação/expiração continuam com comportamento esperado.

**Estimativa:** 3–5 pessoa-dias.  **Dependências:** WTR-03, WTR-04.

### WTR-06 — Cobrir todos os caminhos de upload

**História:** Como responsável pela segurança, quero que todos os uploads que possam resultar em compartilhamento passem pela mesma política para evitar bypass da marca.

**Descrição:** Mapear rotas, jobs e fluxos ativos, incluindo rotas de `routes_files.py`; integrar o serviço compartilhado ou remover/restringir caminhos alternativos. Alinhar API/BFF e tratamento dos erros.

**Aceite:**
- Inventário de endpoints ativos revisado.
- Cada caminho entregável marca o formato elegível ou é explicitamente bloqueado/restrito.
- Testes de integração demonstram que não há rota ativa que entregue o original sem marca para formatos elegíveis.
- Contrato só aceita opções permitidas pelo servidor.

**Estimativa:** 2–4 pessoa-dias.  **Dependência:** WTR-05.

### WTR-07 — Registrar estado e auditoria da transformação

**História:** Como auditor, quero saber se, quando e sob qual política o arquivo foi marcado para apoiar rastreabilidade e suporte.

**Descrição:** Definir metadados mínimos no banco/log de auditoria, avaliar migração e preservar identificadores de versão/checksum conforme política aprovada.

**Aceite:**
- Registro identifica estado, data/versão da política e arquivo/share, conforme decisão de dados.
- Não registra conteúdo do documento, tokens ou dados pessoais não aprovados.
- Falha e sucesso ficam distinguíveis sem revelar informação sensível.
- Migração é compatível com registros existentes e rollback planejado.

**Estimativa:** 2–4 pessoa-dias.  **Dependências:** WTR-01, WTR-05.

### WTR-08 — Comunicar transformação e erros no upload

**História:** Como usuário, quero saber quais arquivos serão marcados e receber uma mensagem útil caso a transformação falhe.

**Descrição:** Atualizar aviso/estado no frontend conforme necessidade observada; exibir mensagens para formato não suportado, arquivo inválido e erro temporário sem expor detalhes internos.

**Aceite:**
- Usuário é informado sobre a política aplicada antes ou durante o envio.
- Erros permitem corrigir/substituir o arquivo ou tentar novamente quando seguro.
- Nenhuma mensagem promete marca em formato fora do escopo.
- A interface continua acessível e não perde dados do formulário após falha recuperável.

**Estimativa:** 1–3 pessoa-dias.  **Dependência:** WTR-05.

### WTR-09 — Validar segurança, qualidade e desempenho

**História:** Como equipe de operação e segurança, quero evidências de testes para confirmar que a marca não compromete conteúdo, controles ou experiência.

**Descrição:** Testes unitários, integração MIP/S3, casos de abuso de recursos, amostras representativas e medição de latência/CPU/memória.

**Aceite:**
- PDF e imagem validados nos casos e limites aprovados.
- Upload grande, corrompido, formato falso, timeout e erro de biblioteca seguem política fail-closed.
- Rollback de banco e limpeza S3 verificados.
- Latência e recursos medidos e aprovados por responsáveis operacionais.
- Relatório registra casos não suportados e riscos residuais.

**Estimativa:** 4–6 pessoa-dias.  **Dependências:** WTR-03 a WTR-08.

### WTR-10 — Ativar gradualmente e preparar rollback

**História:** Como responsável pela operação, quero ativar a marca de forma controlada para observar impacto e desativar a mudança com segurança, se necessário.

**Descrição:** Planejar configuração por ambiente/feature flag, monitoramento, suporte, comunicação e critério de rollback, sem remover a proteção de dados já enviados.

**Aceite:**
- Plano de implantação e rollback aprovado.
- Métricas de sucesso/falha, latência e erros observáveis sem conteúdo sensível.
- Ativação inicial tem escopo/ambiente definidos.
- Rollback não torna arquivos já marcados indisponíveis e não reexpõe originais.

**Estimativa:** 2–3 pessoa-dias.  **Dependências:** WTR-09 e aprovação operacional.

## Riscos e mitigação

| Risco | Impacto | Mitigação proposta |
|---|---|---|
| Assinatura digital de PDF invalidada | Documento perde evidência de integridade | Decidir política antes da implementação; detectar/recusar ou tratar com exceção formal; comunicar usuário. |
| MIP e watermark incompatíveis em alguns documentos | Upload falha ou política de classificação é alterada | Integrar somente depois do MIP; testar rótulos e arquivos protegidos com responsável MIP; falhar fechado. |
| Rota de upload alternativa não usa o serviço | Bypass da marca | Mapear e testar todos os endpoints/jobs; centralizar serviço ou restringir rotas. |
| Baixa legibilidade ou marca cobre conteúdo | Piora da usabilidade/documento ilegível | Definir layout acessível; validar amostras variadas e recolher aprovação dos usuários. |
| Arquivo malformado ou dimensões excessivas consomem recursos | DoS, timeout, esgotamento de CPU/memória | Limites de tamanho/páginas/pixels, timeout, execução isolada e monitoramento. |
| Dependência/licença/binário não compatível com container | Falha de deploy ou risco de supply chain | Aprovar licença e CVEs, fixar versões, validar imagem de produção e processo de atualização. |
| Usuário recebe arquivo sem marca por fallback | Perda da proteção esperada | Fail-closed para formatos cobertos; rollback transacional e teste explícito de falhas. |
| Marca contém dado pessoal excessivo | Exposição de destinatário/remetente e risco de privacidade | Preferir texto genérico/ID opaco; minimizar retenção e obter aprovação de Privacidade. |
| Preservação do original abre caminho de vazamento | Destinatário obtém arquivo desprotegido | Se original for necessário, separar chave/permissões e validar que nenhum download externo o alcança. |
| Tempo de upload aumenta | Abandono ou timeout | Medir amostras e concorrência; limitar processamento síncrono; considerar fila somente se latência justificar. |

## Sequência sugerida para planejamento

1. **Refinamento e decisões (WTR-01):** fechar política e amostras de teste.
2. **Fundação e bibliotecas (WTR-02):** validar compatibilidade, licença e container.
3. **Transformadores por formato (WTR-03, WTR-04):** implementar PDF e imagens; podem avançar parcialmente em paralelo após WTR-02.
4. **Integração segura (WTR-05, WTR-06, WTR-07):** conectar ao fluxo, cobrir rotas e auditoria.
5. **Experiência e operação (WTR-08, WTR-09, WTR-10):** mensagens, validação, implantação gradual e rollback.

## Critério de pronto do MVP

- A marca aprovada aparece em todos os PDFs e imagens estáticas elegíveis enviados pelos caminhos suportados.
- Nenhum caminho do escopo entrega silenciosamente original sem marca em caso de falha.
- MIP, S3, transação, rollback, aprovação, expiração e download passaram pelos testes relevantes.
- Formatos não cobertos e arquivos assinados/protegidos seguem política explícita e comunicada.
- Dependências, métricas, suporte e plano de rollback foram aprovados.

## Decisões pendentes para o refinamento do backlog

- Qual texto exato e identidade visual serão usados?
- A marca conterá ID opaco do compartilhamento? Haverá dado pessoal?
- PDFs assinados digitalmente serão recusados, aceitos sem marca ou tratados como cópia derivada?
- Quais formatos de imagem serão obrigatórios e qual será a política para GIF animado?
- Os formatos fora do MVP podem continuar sendo compartilhados sem marca ou devem ser bloqueados?
- O original precisa ser preservado? Quem poderá acessá-lo e por quanto tempo?
- Qual latência adicional é aceitável e quais limites máximos de arquivo/páginas/pixels/concurrency se aplicam?
- As estimativas devem ser convertidas para story points e recalibradas pela equipe responsável?
