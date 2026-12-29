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

## Nota de precisão

A recomendação é deliberadamente conservadora. O refinamento final ainda depende de decisões de política, teste de fidelidade em arquivos representativos, validação de licença/runtime e inventário dos consumidores dos endpoints antigos. Portanto, este documento reduz ambiguidades e indica a decisão padrão, mas não afirma que toda regra de negócio já foi aprovada.
