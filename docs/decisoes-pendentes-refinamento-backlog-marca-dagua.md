# Decisões pendentes para o refinamento do backlog — marca d’água

**Sistema:** SCAC — Solução de Compartilhamento de Arquivos Corporativos
**Status:** Para decisão de Produto, Segurança, Privacidade, responsável MIP e Operação
**Documentos de origem:** [`avaliacao-viabilidade-marca-dagua.md`](./avaliacao-viabilidade-marca-dagua.md) e [`proposta-implementacao-marca-dagua.md`](./proposta-implementacao-marca-dagua.md)
**Especificação relacionada:** [`especificacao-tecnica-marca-dagua.md`](./especificacao-tecnica-marca-dagua.md)

## Objetivo

Este documento transforma as dúvidas abertas dos documentos-base em decisões rastreáveis, com recomendação, responsável sugerido e efeito no escopo. As recomendações são uma proposta segura para refinamento; não substituem aprovações de Segurança, Privacidade, MIP, Produto ou Operação.

## Decisões bloqueadoras do MVP

| ID | Decisão necessária | Recomendação para o refinamento | Quem deve aprovar | Efeito se ficar em aberto |
|---|---|---|---|---|
| D-01 | **Qual é a garantia: quais arquivos e compartilhamentos precisam sair marcados?** | Tornar obrigatória a marca para PDF e imagens estáticas elegíveis em todo novo compartilhamento externo. Nenhuma rota pode entregar silenciosamente um arquivo elegível sem marca. Não fazer backfill automático nesta entrega; arquivos antigos/sem estado verificável devem ser bloqueados para novos compartilhamentos até serem reenviados ou tratados por fluxo aprovado. | Produto + Segurança | O MVP não consegue provar que a política vale para todos os caminhos de entrega. |
| D-02 | **Quais formatos serão cobertos e o que ocorre com os demais?** | MVP: PDF e imagens estáticas `.jpg`, `.jpeg`, `.png`, `.bmp`, `.tiff` e `.webp`, após protótipo de suporte. Excluir GIF (inclusive animação), Office, TXT, CSV, MP4, MP3 e compactados. Enquanto a política de formato não marcado não for aprovada, rejeitar os formatos fora do escopo no fluxo de compartilhamento que exige watermark; não alegar que foram marcados. | Produto + Segurança + MIP | Os validadores atuais não equivalem à política de marca. O backend hoje também aceita `.csv`, `.mp4` e `.mp3` como bypass MIP; esse detalhe não está explicitado nos documentos-base. |
| D-03 | **Qual será o texto e a aparência da marca?** | Começar com texto institucional neutro, por exemplo **“COMPARTILHAMENTO EXTERNO”**, sem alegar nível de classificação. Para PDF, repetir em todas as páginas; para imagem, usar composição legível sem encobrir o assunto. Posição, escala, cor e opacidade devem ser aprovadas em amostras reais antes da implementação final; não fixar valores sem teste visual. | Produto + Segurança/Comunicação | Bloqueia configuração final e teste de aceitação visual. |
| D-04 | **A marca identifica uma pessoa ou compartilhamento?** | Não inserir nome, e-mail ou outro dado pessoal no MVP. Usar somente texto genérico. Se a rastreabilidade individual for indispensável, avaliar ID opaco de compartilhamento com Privacidade e Segurança. Não incluir identificador antes dessa aprovação. | Privacidade + Segurança + Produto | ID por compartilhamento muda armazenamento, reuso, retenção e custo: cada compartilhamento poderá exigir uma cópia marcada própria. |
| D-05 | **O original sem marca será preservado?** | Não preservar uma cópia acessível do original no fluxo de entrega. Armazenar no S3 apenas os bytes resultantes do processamento MIP seguido da marca. Se houver exigência de preservação, especificar bucket/prefixo, ACL, finalidade, retenção, exclusão e prova de que nenhum download externo ou URL pré-assinada expõe o original. | Segurança + Dados/Storage + Produto | Sem a decisão, não se fecha modelo de armazenamento, rollback, custo nem proteção contra vazamento do original. |
| D-06 | **Como tratar PDF assinado, criptografado ou incompatível com MIP?** | Rejeitar PDF assinado digitalmente quando a aplicação da marca invalidar sua assinatura; rejeitar PDF protegido/criptografado que não possa ser processado. Não aceitar sem marca como fallback. Confirmar com MIP se a saída após o processamento pode ser aberta e marcada sem contornar classificação/proteção. | Segurança + MIP + Produto | A inclusão de conteúdo normalmente altera o PDF e pode invalidar assinatura; é bloqueio de política e aceite. |
| D-07 | **Qual a política para falha da transformação?** | Fail-closed para formatos que a política exige marcar: não gravar nem disponibilizar o original, reverter o share e remover objetos S3 parciais. Devolver erro controlado, sem stack trace. Não permitir ao browser escolher “ignorar marca”. | Segurança + Produto + Operação | Sem decisão explícita, não é possível definir status HTTP, mensagens ou critério de rollback. |
| D-08 | **Quais metadados e evidências serão persistidos?** | Persistir ao menos estado da marca e versão da política no registro do arquivo, para distinguir arquivo verificado de arquivo antigo/desconhecido. Usar `RestrictedFile.checksum` somente após confirmar sua semântica; recomendação: hash SHA-256 dos bytes finais armazenados. Auditar resultado, versão, duração e identificadores técnicos; não registrar conteúdo do arquivo ou dados pessoais adicionais. | Segurança + Dados/DB + Auditoria | A rota de compartilhamento por `file_ids` não consegue diferenciar atualmente arquivo marcado de arquivo legado. A decisão pode exigir migration e coordenação do processo externo de banco. |
| D-09 | **Quais limites e SLA serão aplicados? O processamento será síncrono?** | Fazer um spike com amostras não sensíveis e concorrência representativa. Definir limite específico de páginas PDF, pixels da imagem, bytes e tempo; o limite atual de upload é 500 MiB e o timeout MIP é 120 s, mas nenhum deles valida custo/tempo do watermark. Manter síncrono no MVP apenas se p95 e memória estiverem dentro do SLA aprovado; caso contrário, planejar fila/status como escopo adicional. | Operação + Produto + Engenharia | Sem limites, arquivos grandes/malformados podem consumir CPU/memória e prolongar o request. |
| D-10 | **Quais bibliotecas e condições de licença/execução são aceitáveis?** | Avaliar Pillow para imagens e PyMuPDF como candidato para PDF, sem assumir aprovação. Confirmar licença (PyMuPDF possui alternativas AGPL/comercial), CVEs, suporte ao Python 3.14 da imagem, disponibilidade no JFrog e comportamento no container de produção antes de fixar versões. | Jurídico/licenciamento + Segurança de supply chain + Engenharia | Bloqueia `requirements.txt`, build e aprovação de produção. |
| D-11 | **Como tratar os caminhos alternativos e arquivos já cadastrados?** | Manter um único pipeline confiável. Refatorar o endpoint legado `/v1/files/upload` para usar o fluxo comum ou desativá-lo se não tiver consumidor; restringir `/upload-local` a desenvolvimento; desabilitar upload direto pré-assinado para arquivos compartilháveis ou acrescentar uma etapa server-side de conclusão/processamento. Em `/shares` e `create_share`, rejeitar arquivo elegível sem estado `applied`. | Segurança + Produto + Engenharia/API | Hoje há uploads diretos sem MIP/watermark e associações por `file_ids`; mudar só `share_service.py` não fecha o bypass. |
| D-12 | **Como ativar, observar e reverter?** | Validar primeiro em ambiente não produtivo com flag/configuração explícita. Em produção, não permitir que “desligar a flag” resulte em upload elegível sem marca: rollback deve bloquear temporariamente o fluxo elegível ou reverter a versão sem reexpor originais. Medir sucesso/falha, tempo, memória e limpeza S3 sem registrar bytes. | Operação + Segurança + Produto | Ativação pode criar arquivos fora da política ou dificultar recuperação operacional. |
| D-13 | **Qual estimativa será usada no planejamento?** | Reestimar as histórias com o time após D-01 a D-11. Tratar os números atuais apenas como ordem de grandeza; não converter automaticamente para compromisso ou story points. | Engenharia/PO | Os documentos divergem: o parecer menciona 25–39 pessoa-dias; a tabela da proposta soma 10 dias (1 dia para cada WTR-01…WTR-10), sem reconciliação ou decomposição que justifique a diferença. |

## Recomendação de decisão mínima para destravar a prova de conceito

A decisão mínima recomendada é aprovar ou ajustar estes defaults antes de refinar as histórias técnicas:

1. **Escopo:** PDF e imagens estáticas `.jpg`, `.jpeg`, `.png`, `.bmp`, `.tiff` e `.webp`; GIF, Office, TXT, CSV e mídia ficam fora.
2. **Política de não marcados:** formatos elegíveis não podem ser entregues sem marca; formatos fora do escopo não podem seguir sem uma exceção formal. Arquivos legados sem estado verificável não podem ser anexados a novo share até reprocessamento/reenvio aprovado.
3. **Marca:** texto genérico “COMPARTILHAMENTO EXTERNO”; sem nome/e-mail; posição e opacidade aprovadas por protótipo visual.
4. **Original:** não manter cópia não marcada acessível pelo fluxo de compartilhamento.
5. **PDF:** recusar assinado/criptografado quando a transformação não puder preservar a política acordada; nunca fazer fallback silencioso.
6. **Falha:** rollback e limpeza de objetos parciais; erro controlado; nenhum link de entrega é criado para bytes não conformes.
7. **Rastreabilidade:** guardar `watermark_status` e versão da política; calcular hash do objeto final no campo `checksum` somente após confirmar o contrato atual desse campo e o algoritmo esperado.
8. **Rotas:** retirar bypass ou fazer cada caminho entregável usar o pipeline comum antes de habilitar a regra.
9. **Bibliotecas/limites:** aprovar licenças, compatibilidade Python 3.14 e limites de processamento depois de spike com amostras e benchmark.
10. **Estimativa:** recalcular após o spike e após confirmar o destino dos endpoints legados.

## Perguntas para resposta do responsável

Se preferir, responda copiando e completando os itens abaixo; “aprovar recomendação” é suficiente para cada item:

- Escopo de formatos e política para os demais: ____________________
- Tratamento de arquivos antigos/`file_ids` e rotas legadas: ____________________
- Texto/layout da marca: ____________________
- Identificador pessoal ou opaco na marca: ____________________
- Preservar original? retenção e acesso, se sim: ____________________
- Política para PDF assinado/criptografado/MIP incompatível: ____________________
- SLA, limites por página/pixels/arquivo e síncrono ou fila: ____________________
- Bibliotecas/licenças aprovadas: ____________________
- Metadados e retenção de auditoria: ____________________
- Critério de ativação/rollback: ____________________
- Método de estimativa do time: ____________________

## Guia de decisão para gestores

Esta seção foi escrita para quem precisa aprovar as regras do produto sem precisar conhecer detalhes de programação. Para cada assunto, ela explica a pergunta em linguagem direta, mostra o que muda para as pessoas usuárias e sugere uma resposta inicial. A equipe técnica traduzirá as decisões aprovadas em requisitos e tarefas.

### Como usar este documento

1. Leia o **resumo para decisão** abaixo para entender o que está sendo proposto.
2. Para cada decisão D-01 a D-13, escolha a recomendação ou descreva uma alternativa.
3. Quando houver impacto em segurança, privacidade, MIP, operação ou licenciamento, a aprovação deve incluir a área indicada — uma decisão de Produto, sozinha, não substitui essas aprovações.
4. Se não houver informação suficiente para decidir, responda **“precisamos avaliar”** e indique quem deve trazer a informação. A equipe não tratará silêncio como aprovação.
5. Ao responder, registre também nome/área responsável e data. Isso evita interpretações diferentes durante o desenvolvimento.

### Resumo em linguagem simples

A proposta é que, ao compartilhar certos documentos, o sistema acrescente automaticamente uma marca visível antes de disponibilizá-los ao destinatário. A alteração aconteceria no servidor, não no computador do usuário. Para começar com um escopo controlado, a sugestão é cobrir PDF e imagens estáticas aprovadas, aplicar a marca a cada página de PDF ou à imagem inteira e impedir que um arquivo que deveria ser marcado seja compartilhado sem marca por causa de erro técnico.

Antes de desenvolver, precisamos combinar o que a marca dirá, quais arquivos serão aceitos, o que fazer com arquivos antigos e documentos assinados, se o original será guardado, quais limites de tamanho/tempo serão aplicados e quem aprova biblioteca e operação. Essas escolhas mudam o comportamento do usuário, o custo, o armazenamento e a segurança; por isso não devem ser decididas implicitamente pela equipe de desenvolvimento.

### Decisões explicadas uma a uma

#### D-01 — Em quais compartilhamentos a marca deve ser obrigatória?

**Em termos simples:** queremos marcar todo arquivo novo que alguém compartilhe, apenas compartilhamentos externos, ou somente alguns tipos de compartilhamento?

**Por que precisamos decidir:** se a regra disser apenas “marcar PDF e imagens”, ainda falta dizer quando ela se aplica. Por exemplo, um PDF pode ser enviado para um parceiro externo ou compartilhado dentro da própria empresa; a regra pode ser diferente nesses casos.

**Opções para escolher:**
- **A. Obrigatória em todo compartilhamento externo novo de PDF/imagem elegível (recomendado).** Regra previsível e fácil de verificar.
- **B. Obrigatória em todo compartilhamento, inclusive interno.** Mais abrangente; pode afetar fluxos internos e documentos de trabalho.
- **C. Aplicada somente em situações específicas.** É necessário descrever quais situações e como o sistema as identifica.

**Recomendação:** A. Não alterar arquivos já armazenados automaticamente nesta entrega; decidir separadamente como tratar arquivo antigo quando alguém tentar compartilhá-lo novamente.

**Se ficar sem resposta:** não é possível definir quais uploads devem ser marcados nem provar que nenhum compartilhamento sujeito à regra escapou.

**Resposta:** opção ___; exceções/observações ___; área que aprova ___; responsável ___; data ___ .

#### D-02 — Quais tipos de arquivo entram na primeira entrega?

**Em termos simples:** a marca funciona de forma diferente conforme o tipo de arquivo. Precisamos publicar uma lista do que será transformado e do que o sistema fará com os demais.

**Opções para escolher:**
- **A. Primeira fase com PDF e imagens estáticas aprovadas (recomendado):** JPEG, PNG, BMP, TIFF e WebP somente após testes. GIF animado, documentos Office, texto, planilhas CSV, áudio, vídeo e arquivos compactados ficam fora dessa fase.
- **B. Incluir também formatos Office desde o início.** Amplia o benefício, mas exige converter/alterar documentos com layouts, fórmulas, macros ou recursos que podem mudar.
- **C. Aceitar formatos não marcados.** Mais conveniente para quem envia, mas significa que alguns compartilhamentos sujeitos à proteção não terão marca. Exige aprovação explícita de Segurança e comunicação clara ao usuário.
- **D. Recusar formatos que ainda não conseguimos marcar (recomendado para uma política obrigatória).** Pode impedir o envio desses formatos até uma fase futura.

**Importante:** “o sistema já aceita esse formato” não significa “o formato recebe marca”. Os fluxos técnicos atuais aceitam alguns formatos além da proposta, então a política precisa esclarecer se esses arquivos serão aceitos sem marca ou bloqueados.

**Resposta:** formatos obrigatórios ___; formatos que podem ser aceitos sem marca ___; formatos a bloquear ___; área que aprova ___ .

#### D-03 — O que a marca deve dizer e como deve aparecer?

**Em termos simples:** precisamos aprovar as palavras e a aparência que ficarão visíveis no documento enviado.

**Exemplos de texto:** “COMPARTILHAMENTO EXTERNO” descreve a condição de envio; “CONFIDENCIAL” sugere uma classificação de segurança. Esses textos não significam a mesma coisa. Só usar um nível de classificação se ele corresponder à política corporativa.

**O que escolher:** texto exato, idioma, posição, tamanho, cor/contraste e transparência. Em PDF, a proposta é repetir a marca em todas as páginas. Em imagem, ela deve ser legível sem esconder o assunto principal. A equipe apresentará amostras antes da aprovação final de aparência.

**Recomendação:** começar com texto neutro “COMPARTILHAMENTO EXTERNO”, sem indicar uma classificação que o sistema não verificou.

**Se ficar sem resposta:** a equipe não deve inventar o texto nem fixar aparência definitiva; somente um protótipo técnico poderá ser feito com rótulo claramente provisório.

**Resposta:** texto exato ___; posição preferida ___; observações sobre identidade visual/legibilidade ___; aprovadores ___ .

#### D-04 — A marca deve identificar quem recebeu o arquivo?

**Em termos simples:** além de um texto genérico, queremos colocar na página o nome, e-mail ou algum identificador do destinatário?

**Exemplo:** um documento com “COMPARTILHAMENTO EXTERNO” é igual para todos. Um documento com e-mail do destinatário pode ajudar a investigar uma cópia vazada, mas revela dado pessoal e exige regras de acesso e retenção.

**Opções para escolher:**
- **A. Somente texto genérico, sem dado pessoal (recomendado para começar).** Menor impacto de privacidade e mais simples de armazenar/reutilizar.
- **B. Incluir um identificador aleatório do compartilhamento.** Permite relacionar a marca a um registro autorizado, sem imprimir diretamente nome/e-mail; ainda exige definir quem pode fazer essa consulta e por quanto tempo o dado é mantido.
- **C. Incluir nome ou e-mail do destinatário.** Maior identificação visual e maior impacto de privacidade; requer aprovação de Privacidade e Segurança, além de regras para destinatários múltiplos.

**Resposta:** opção ___; finalidade de rastreamento ___; quem pode consultar a relação entre identificador e destinatário ___; retenção ___; aprovação de Privacidade ___ .

#### D-05 — O sistema deve guardar também uma cópia do arquivo original?

**Em termos simples:** depois de criar a versão marcada, devemos conservar o arquivo que a pessoa enviou, sem a marca?

**Opções para escolher:**
- **A. Não guardar uma cópia original disponível para compartilhamento (recomendado).** O objeto entregue é a versão processada; reduz o risco de alguém obter o arquivo sem marca.
- **B. Guardar o original para uso interno controlado.** Pode ajudar em necessidades operacionais, mas exige definir local separado, quem pode acessar, justificativa, prazo de retenção e exclusão. O original nunca pode ser acessível por link destinado ao usuário externo.

**Importante:** manter uma cópia protegida pode aumentar armazenamento e obrigações de segurança. Essa cópia não deve ser confundida com a limpeza temporária necessária quando um upload falha.

**Resposta:** opção ___; se guardar, finalidade ___; equipe autorizada ___; retenção/exclusão ___; aprovadores de Segurança e Storage ___ .

#### D-06 — O que fazer com PDF assinado, protegido ou incompatível com MIP?

**Em termos simples:** colocar uma marca altera o documento. Em muitos casos, isso invalida a assinatura digital, e alguns arquivos protegidos não podem ser editados sem afetar a proteção.

**Opções para escolher:**
- **A. Recusar o envio e explicar o motivo (recomendado quando a assinatura/proteção precisa ser preservada).** A pessoa poderá enviar uma versão adequada ou usar um fluxo alternativo aprovado.
- **B. Permitir uma exceção sem marca.** O arquivo segue sem a proteção visual; essa exceção precisa ter motivo, autorização e registro definidos.
- **C. Transformar e aceitar que a assinatura deixe de ser válida.** Só é aceitável se o negócio confirmar que a assinatura não precisa continuar válida e o usuário for avisado.

**Pergunta para MIP:** a saída do processamento MIP pode ser aberta e marcada sem remover ou enfraquecer a classificação/proteção? A resposta deve vir do responsável MIP, não ser presumida pela engenharia.

**Recomendação:** A para arquivos que não podem ser transformados com segurança; nunca substituir silenciosamente pelo original sem marca.

**Resposta:** opção por PDF assinado ___; por arquivo criptografado/protegido ___; parecer MIP ___; área que aprova ___ .

#### D-07 — Se a marca falhar, o usuário ainda pode compartilhar o arquivo?

**Em termos simples:** o que acontece se o arquivo estiver corrompido, a biblioteca falhar ou o processamento exceder o limite?

**Opções para escolher:**
- **A. Bloquear o compartilhamento e pedir novo envio ou correção (recomendado).** O sistema não entrega o arquivo sem marca. Pode haver uma mensagem de erro e uma nova tentativa.
- **B. Permitir seguir sem marca em uma exceção aprovada.** Exige dizer quem pode autorizar, para quais formatos/situações e como essa exceção será auditada.

**Recomendação:** A. Uma falha técnica não deve se transformar automaticamente em uma exceção de segurança.

**Resposta:** opção ___; quem pode autorizar exceção, se houver ___; mensagem desejada ao usuário ___; aprovadores ___ .

#### D-08 — Que evidência o sistema deve guardar?

**Em termos simples:** precisamos conseguir distinguir um arquivo que passou pelo processo novo de um arquivo antigo ou não verificado.

**Recomendação:** guardar um estado de processamento e a versão da regra usada. Avaliar se o campo de checksum existente pode guardar o identificador matemático (SHA-256) da versão final armazenada. Um checksum ajuda a reconhecer se os bytes mudaram; não contém o documento, mas ainda é um dado técnico ligado ao arquivo.

**O que aprovar:** quais metadados ficam no banco, quais eventos vão para auditoria, quem pode consultar esses dados e por quanto tempo. Logs não devem conter o conteúdo, tokens nem links temporários de acesso.

**Se ficar sem resposta:** não será possível identificar com segurança se um arquivo pré-existente foi marcado.

**Resposta:** aprovar estado e versão da política? ___; checksum final? ___; eventos de auditoria ___; acesso/retenção ___; responsáveis de Dados, Segurança e Auditoria ___ .

#### D-09 — Qual tamanho e tempo de processamento são aceitáveis?

**Em termos simples:** documentos grandes ou com muitas páginas podem levar mais tempo e consumir mais recursos. Precisamos combinar limites e o tempo máximo que a pessoa usuária deve esperar.

**Opções para escolher:**
- **A. Processar durante o envio, se medições mostrarem que atende ao tempo de espera e à capacidade operacional (recomendado para um MVP simples).**
- **B. Colocar o processamento em fila e avisar quando terminar.** Mais adequado para processamento demorado, mas cria uma experiência assíncrona e requer status, notificações e tratamento de falhas adicionais.

**O que ainda será medido:** máximo de bytes, páginas por PDF, dimensões/pixels por imagem, duração e uso de memória. O limite atual de upload não foi validado para essa transformação; os números devem vir de teste, não de chute.

**Resposta:** fluxo síncrono ou em fila ___; tempo máximo aceitável ___; volumes típicos/picos conhecidos ___; quem aprova os limites ___ .

#### D-10 — Quais bibliotecas e licenças podem ser usadas?

**Em termos simples:** a marca será aplicada com componentes de software. Antes de incluí-los no produto, precisamos confirmar custo/licença, segurança e compatibilidade com os servidores da empresa.

**A equipe técnica verificará:** licença para uso comercial, vulnerabilidades conhecidas, compatibilidade com a versão Python/container usada, disponibilidade pelo repositório de pacotes interno e dependências adicionais de sistema. Pillow e PyMuPDF são apenas candidatos neste momento, não uma escolha final.

**Decisão esperada dos gestores:** indicar o processo e os aprovadores necessários para licenciamento e Segurança de Supply Chain; não é necessário escolher uma biblioteca sem avaliação técnica.

**Resposta:** áreas/aprovadores de licenciamento ___; política ou restrições conhecidas ___; aprovação de supply chain ___ .

#### D-11 — Como lidar com arquivos antigos e outros caminhos de envio?

**Em termos simples:** hoje existem formas diferentes de carregar ou associar arquivos. Se apenas o formulário principal aplicar a marca, outro caminho pode permitir que um arquivo passe sem o mesmo tratamento.

**Opções para escolher:**
- **A. Todos os caminhos ativos passam pela mesma regra; desativar os que não puderem ser protegidos (recomendado).** Maior consistência; pode exigir ajustar integrações existentes.
- **B. Manter exceções por sistema/rota.** Exige uma lista de exceções, dono de negócio, finalidade, prazo e controles compensatórios.
- **C. Reprocessar arquivos antigos em massa.** Não recomendado como parte inicial: envolve risco, custo, retenção, possíveis alterações de documentos e estratégia de reversão. Pode ser um projeto separado.

**Recomendação:** não permitir que um arquivo antigo ou enviado por caminho alternativo seja tratado como conforme só porque existe no banco. Antes de novo compartilhamento, deve ser verificado ou enviado novamente pelo fluxo protegido.

**Resposta:** opção ___; sistemas/integrações dependentes conhecidos ___; arquivos antigos: bloquear, reenviar ou reprocessar? ___; responsáveis ___ .

#### D-12 — Como liberar a funcionalidade e como voltar atrás?

**Em termos simples:** a equipe precisa testar antes de liberar para todos. Se houver problema em produção, a reversão não pode abrir acesso a arquivos sem marca.

**Recomendação:** começar em ambiente de teste, validar qualidade e operação e só então ativar conforme aprovação. Se for necessário interromper a função, o comportamento seguro pode ser pausar novos envios dos formatos sujeitos à regra até corrigir — não entregar o original sem marca.

**O que precisa ficar combinado:** quem autoriza a ativação, quais sinais serão monitorados (falhas, duração, uso de recursos e limpeza de arquivos temporários), quem atende incidentes e quem pode determinar pausa/rollback.

**Resposta:** ambientes/etapas de liberação ___; critérios para liberar ___; responsável por ativar ___; responsável por pausar/rollback ___; contatos operacionais ___ .

#### D-13 — Como estimar e priorizar o trabalho?

**Em termos simples:** os documentos existentes apresentam estimativas diferentes. Uma estimativa é esforço de trabalho (pessoa-dias); outra não deve ser confundida com prazo de calendário. As incertezas de rotas alternativas, banco, bibliotecas e testes ainda podem alterar o tamanho do trabalho.

**Recomendação:** não aprovar um número como compromisso agora. Primeiro fechar as decisões de escopo, fazer uma prova técnica e mapear os caminhos ativos. Depois, Engenharia divide o trabalho em histórias menores, estima esforço e dependências; Produto prioriza e Operação informa janelas de liberação.

**Resposta:** responsável por reestimar ___; método de estimativa do time ___; prioridade de negócio ___; data/reunião de refinamento ___ .

### Formulário consolidado para retorno dos gestores

Copie e preencha. Se não houver decisão, use “em avaliação”, informe quem precisa participar e uma data prevista para retorno.

```text
D-01 Escopo dos compartilhamentos: opção ___ / observações ___
D-02 Formatos incluídos, bloqueados e permitidos sem marca: ___
D-03 Texto exato e orientação visual: ___
D-04 Identificação na marca: opção ___ / finalidade ___ / retenção ___
D-05 Cópia original: opção ___ / finalidade e controles, se aplicável ___
D-06 PDF assinado/protegido e compatibilidade MIP: ___
D-07 O que fazer quando a transformação falhar: ___
D-08 Metadados, auditoria, acesso e retenção: ___
D-09 Processamento síncrono ou em fila / tempo e limites desejados: ___
D-10 Aprovadores de licença e segurança de dependências: ___
D-11 Arquivos antigos, integrações e caminhos alternativos: ___
D-12 Critérios de ativação, monitoramento e rollback: ___
D-13 Responsável e momento para reestimar/priorizar: ___

Participantes/aprovadores: ___
Responsável por consolidar as respostas: ___
Data da resposta: ___
Itens ainda em avaliação, responsável e previsão: ___
```

### O que acontece depois do retorno

A equipe técnica registrará as decisões aprovadas, atualizará a especificação técnica e converterá os itens em histórias de backlog com critérios de aceite. Decisões que alterem segurança, privacidade, MIP, armazenamento ou formatos serão encaminhadas aos aprovadores correspondentes. Enquanto uma decisão bloqueadora estiver em avaliação, ela não será tratada como autorizada para produção.

## Nota de precisão

A recomendação é deliberadamente conservadora. O refinamento final ainda depende de decisões de política, teste de fidelidade em arquivos representativos, validação de licença/runtime e inventário dos consumidores dos endpoints antigos. Portanto, este documento reduz ambiguidades e indica a decisão padrão, mas não afirma que toda regra de negócio já foi aprovada.
