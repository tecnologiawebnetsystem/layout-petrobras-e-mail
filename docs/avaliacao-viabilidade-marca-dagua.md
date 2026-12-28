# Avaliar a viabilidade técnica da inclusão de marca d'água

**Status:** Parecer técnico preliminar — baseado na leitura estática do código existente
**Sistema:** SCAC — Solução de Compartilhamento de Arquivos Corporativos

## Descrição

Avaliar a viabilidade técnica de implementar marca d'água nos documentos gerados ou compartilhados pela aplicação, atendendo aos requisitos de segurança e rastreabilidade sem impacto indevido na experiência do usuário.

## Critérios de aceite

- [x] Análise técnica das tecnologias e do fluxo atual realizada.
- [x] Tipos de documentos tratados pelo pipeline atual identificados.
- [x] Impactos, restrições e dependências documentados.
- [x] Parecer técnico e recomendação de implementação registrados.

## Parecer executivo

**A adoção é tecnicamente viável.** O ponto de integração recomendado é o backend, no fluxo central de criação do compartilhamento, após o processamento MIP e antes do envio ao S3. Assim, o conteúdo efetivamente disponibilizado ao destinatário é marcado no servidor, sem depender de alterações feitas pelo navegador.

Recomenda-se uma primeira fase com **marca d'água visível em PDF e imagens**. O suporte a documentos Office deve ser avaliado separadamente, pois exige preservar formatação, macros e rótulos/proteções. Vídeo, áudio e marca d'água invisível ficam fora da primeira fase.

Este parecer é uma avaliação estática; não inclui instalação de bibliotecas, benchmark, protótipo ou validação com documentos reais. A recomendação deve ser confirmada com Segurança da Informação, responsável pelo MIP e área de negócio antes da implementação.

## Arquitetura e fluxo atual

O frontend Next.js atua como BFF e envia os dados ao backend FastAPI. No fluxo de criação de compartilhamento, o backend processa os bytes via MIP, envia o resultado ao S3 e grava metadados e vínculos em uma transação:

1. Frontend monta e envia o formulário de compartilhamento.
2. `backend/app/services/share_service.py` recebe os novos uploads.
3. `backend/app/services/mip_processing_service.py` inspeciona/processa formatos compatíveis com MIP; imagens e alguns outros formatos passam por bypass.
4. O resultado é gravado no S3 pelo serviço de armazenamento.
5. O registro do arquivo e sua associação ao compartilhamento são persistidos.

A documentação e implementação do MIP informam que o supervisor aprova ou rejeita, sem transformar o arquivo após o upload. Portanto, a marca deve ser aplicada no pipeline de ingestão, antes da persistência que será usada para entrega.

## Formatos identificados no código

A lista decorre de `backend/app/services/mip_processing_service.py`:

| Grupo | Extensões identificadas | Situação atual / viabilidade |
|---|---|---|
| Office e documentos | `.doc`, `.docx`, `.xls`, `.xlsx`, `.ppt`, `.pptx`, `.pdf`, `.txt` | Passam pelo fluxo MIP; isso não significa que todos possam receber marca sem perda. PDF é candidato à primeira fase. Office requer solução e testes próprios. TXT pode receber uma linha de texto, mas isso altera conteúdo e pode quebrar formatos de consumo. |
| Imagens | `.jpg`, `.jpeg`, `.png`, `.gif`, `.bmp`, `.tiff`, `.webp` | Aceitas como bypass MIP. Marca visível é viável, com cuidados de animação, transparência, orientação, perfil de cor e preservação de metadados. |
| Áudio/vídeo | `.mp4`, `.mp3` | Aceitos como bypass MIP; não há pipeline de transformação de mídia identificado. Vídeo exigiria renderização/overlay; áudio exigiria técnica de áudio e não equivale a marca visual. Não recomendados para a primeira fase. |
| Compactados | `.zip`, `.rar`, `.7z`, `.tar`, `.gz`, `.bz2`, `.xz`, `.z` | Bloqueados pelo pipeline MIP para impedir conteúdo interno não inspecionado. Não devem ser tratados como formatos marcáveis sem uma política explícita de extração e inspeção. |
| Outros | Conforme configuração `mip_fail_closed` | Formatos não reconhecidos podem ser bloqueados. A política de aceitação deve continuar sendo aplicada independentemente da marca d'água. |

A lista de extensões deve ser revalidada contra o componente de seleção no frontend e os endpoints de upload antes da implementação, pois validação de interface não substitui validação no backend.

## Tecnologias e abordagem

### PDF

Uma biblioteca de manipulação de PDF no backend, como **PyMuPDF**, é uma opção a avaliar para inserir texto ou imagem semitransparente em cada página. A escolha final deve considerar licença, compatibilidade com o runtime/container, PDFs protegidos, formulários, assinaturas digitais, rotação, tamanho e preservação de metadados.

Adicionar conteúdo ao PDF pode invalidar assinaturas digitais existentes ou modificar estruturas como formulários. Esses casos devem ter política explícita: recusar, permitir sem transformação com justificativa, ou aplicar marca somente a uma cópia derivada.

### Imagens

**Pillow** é uma opção a avaliar para compor uma marca textual ou um logotipo. O tratamento deve preservar orientação EXIF antes da composição e definir comportamento para GIF animado, canais alpha, imagens grandes, color profiles e formatos que não suportem transparência.

### Office

Não há transformação de Office para marca d'água visível identificada no fluxo atual. Opções a estudar incluem automação/conversão em ambiente isolado ou APIs/ferramentas especializadas. Converter Office para PDF pode alterar layout, recursos, macros, comentários, planilhas e metadados. Não se recomenda incluir Office na primeira fase sem testes de fidelidade e segurança.

### Vídeo, áudio e marca invisível

Vídeo normalmente requer pipeline de mídia (por exemplo, FFmpeg) e recursos computacionais adicionais. Marca invisível/forense depende de algoritmos específicos para cada formato, robustez contra recompressão/edição e capacidade de validação posterior; não há implementação ou dependência correspondente identificada no repositório.

## Arquivos que provavelmente serão alterados

### Implementação principal

- `backend/app/services/share_service.py` — integrar a transformação após `process_upload_file(...)` e antes de `put_object(...)`; preservar a ordem MIP → marca → S3. Centralizar aqui para cobrir o fluxo principal de compartilhamento.
- Novo `backend/app/services/watermark_service.py` — selecionar a estratégia pela extensão/MIME, aplicar a marca, impor limites e devolver bytes transformados mais metadados de processamento. O nome é sugestão; deve seguir a organização adotada pelo time.
- `backend/app/core/config.py` — configurações como ativação por ambiente, texto/modelo padrão, opacidade, posição, limites de resolução/tamanho e política para falha. Segredos e dados pessoais não devem ser definidos como valores fixos no código.
- `backend/requirements.txt` — adicionar somente as dependências aprovadas e testadas para os formatos da primeira fase. Verificar também dependências de sistema e atualização do lock/build, se aplicável.
- `backend/tests/` — testes unitários do serviço de marca e testes de integração do fluxo de compartilhamento, MIP, S3 e rollback.

### Interface e contratos (se a marca tiver opções visíveis ao usuário)

- `app/upload/page.tsx` e componentes de upload associados — apresentar as opções/avisos aprovados, sem implementar transformação no browser.
- `app/api/shares/create/route.ts` — encaminhar somente opções de negócio permitidas e validadas; o backend deve aplicar os valores autorizados.
- `backend/app/api/v1/routes_shares.py` e os schemas correspondentes — validar o contrato se a requisição passar a aceitar uma preferência de marca. A autorização da política deve continuar no backend.

Se a primeira fase adotar política uniforme e obrigatória, provavelmente não será necessário adicionar opção de marca na interface: basta comunicar que o arquivo compartilhado será transformado.

### Fluxo alternativo a revisar

- `backend/app/api/v1/routes_files.py` — contém outros caminhos de upload, incluindo `/files/upload` e `/files/upload-local`. Confirmar se continuam ativos e usados. Se forem suportados em produção ou puderem criar arquivos entregues a destinatários, devem chamar o mesmo serviço central de marca ou ser desabilitados/restringidos; caso contrário haverá caminho para contornar a transformação.

### Metadados e auditoria

- `backend/app/models/restricted_file.py` e migração Alembic — avaliar campos como `watermark_applied`, versão/política e hash do arquivo transformado. Registrar apenas os dados necessários; não armazenar dados pessoais na marca sem finalidade, retenção e aprovação definidas.
- Serviço/rotas de auditoria — registrar sucesso/falha, algoritmo/versão e identificador do arquivo/share. Não registrar o conteúdo dos documentos nem tokens.

## Recomendação de desenho

1. Definir marca visível com texto institucional aprovado, como “CONFIDENCIAL” ou “COMPARTILHAMENTO EXTERNO”, e decidir se haverá identificador individual (por exemplo, ID do compartilhamento). Evitar expor e-mail ou nome do destinatário até aprovação de privacidade e segurança.
2. Aplicar a transformação no backend após MIP e antes do S3, com parâmetros definidos no servidor.
3. Marcar a versão que será entregue. Se for necessário preservar o original, armazená-lo em chave/prefixo separado, com controle de acesso mais restritivo e sem rota de entrega externa.
4. Evitar gerar cópias derivadas repetidas ao reprocessar. Guardar estado/hash/versão para detectar transformação anterior e tornar o processo idempotente.
5. Em falha de transformação, não disponibilizar silenciosamente o original. Definir política fail-closed ou exceção formal por formato, com auditoria e mensagem clara ao usuário.
6. Manter a transformação fora do caminho de aprovação do supervisor, a menos que o negócio exija visualizar a cópia marcada antes da aprovação.

## Impactos, restrições e dependências

- **Experiência:** upload e aprovação podem demorar mais; exibir progresso/estado e erros compreensíveis. Processamento pesado de vídeo e Office não deve bloquear requisições sem limites e timeout.
- **Segurança:** validar conteúdo real, não apenas extensão/MIME informado; limitar tamanho, quantidade, dimensões/páginas e tempo de processamento; evitar execução de conversores com privilégios desnecessários.
- **Integridade:** transformação altera bytes e pode invalidar assinaturas, macros, formulários, metadados, animações, qualidade visual e compatibilidade.
- **Armazenamento:** preservar originais aumenta custo e exige política de acesso, retenção e exclusão.
- **MIP:** manter a ordem após processamento MIP; testar documentos protegidos e rótulos aplicados. A transformação não deve remover ou contornar proteção corporativa.
- **Dependências de sistema:** algumas bibliotecas, especialmente para mídia/conversão, exigem binários e bibliotecas do sistema no container/Dockerfile e monitoramento de CVEs.
- **Auditoria e privacidade:** definir quais identificadores entram na marca, quem pode removê-la, retenção e como investigar vazamentos.
- **Fallback:** não devolver arquivo original sem marca quando a política exigir watermark; falha deve impedir a disponibilização ou seguir exceção formal aprovada.

## Plano de validação e critérios para implantação

- Testar PDFs com várias páginas, orientação, texto/imagens, formulários, proteção MIP e assinatura digital; confirmar quando uma assinatura é invalidada.
- Testar PNG/JPEG/WebP em diferentes tamanhos, orientação EXIF, transparência, perfil de cor e GIF animado; verificar legibilidade e qualidade.
- Confirmar que arquivos enviados por todos os endpoints/fluxos em uso passam pelo serviço ou que caminhos alternativos estão bloqueados.
- Verificar que aprovação, download externo, expiração, cancelamento e auditoria continuam funcionando.
- Simular falha da biblioteca, arquivo corrompido, arquivo acima do limite, timeout e falha no S3; nenhum arquivo desmarcado deve ficar disponível se a política for obrigatória.
- Medir latência, CPU, memória e aumento de armazenamento em amostra representativa e concorrência esperada.
- Validar permissões e recuperação do original, caso ele seja preservado.
- Registrar resultados e decisão de segurança/negócio antes de ativar em produção.

## Conclusão

O código atual oferece um ponto de integração adequado no serviço de compartilhamento, e PDF/imagens são bons candidatos para uma primeira entrega controlada. **Recomendação: implementar uma prova de conceito backend para PDF e imagens, com marca visível, sem suporte inicial a Office, áudio/vídeo ou watermark invisível.** A implantação deve depender da validação de fidelidade, impacto de MIP/assinaturas, desempenho, política de originais e revisão de todos os endpoints de upload.
