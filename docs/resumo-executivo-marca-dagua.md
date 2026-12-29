# Resumo executivo — decisões sobre marca d’água

**Sistema:** SCAC — Solução de Compartilhamento de Arquivos Corporativos
**Público:** Gestores de Produto, Segurança, Privacidade, MIP e Operação
**Objetivo:** obter decisões de negócio para que a equipe possa fechar o escopo e estimar a implementação.

> **Este documento é um resumo para decisão, não uma aprovação automática.** As recomendações abaixo são uma proposta conservadora. Cada área responsável deve confirmar ou registrar uma alternativa. Para contexto, opções e consequências detalhadas, consulte [`decisoes-pendentes-refinamento-backlog-marca-dagua.md`](./decisoes-pendentes-refinamento-backlog-marca-dagua.md).

## O que está sendo proposto

O SCAC aplicaria uma marca visível no servidor antes de disponibilizar determinados arquivos a destinatários. A pessoa que envia o arquivo não precisaria editar o documento manualmente. A recomendação inicial é começar com PDF e imagens estáticas aprovadas, deixando outros formatos para uma fase futura.

A regra de segurança proposta é: **se um arquivo precisa receber marca e o sistema não conseguir aplicá-la, o compartilhamento não deve prosseguir sem marca.** Isso evita que uma falha técnica libere o arquivo original de forma inesperada.

## Decisões solicitadas

| Tema | Recomendação para aprovação | Quem deve participar |
|---|---|---|
| **1. Quando a marca é obrigatória?** | Em todo novo compartilhamento externo de PDF ou imagem elegível. Arquivos antigos não são alterados em massa nesta etapa. | Produto e Segurança |
| **2. Quais formatos entram?** | PDF e imagens estáticas JPEG, PNG, BMP, TIFF e WebP, após confirmação por teste. GIF animado, Office, TXT, CSV, áudio, vídeo e compactados ficam fora do MVP. Definir se formatos fora do escopo serão bloqueados ou terão exceção formal. | Produto, Segurança e MIP |
| **3. O que a marca mostra?** | Texto neutro **“COMPARTILHAMENTO EXTERNO”**, repetido em todas as páginas do PDF e aplicado à imagem sem cobrir o conteúdo. Aprovar amostras visuais antes da liberação. | Produto e Segurança/Comunicação |
| **4. A marca identifica o destinatário?** | Não incluir nome ou e-mail no MVP. Se houver necessidade de rastreabilidade individual, avaliar identificador opaco com Privacidade e Segurança. | Privacidade, Segurança e Produto |
| **5. Guardar o original sem marca?** | Não manter uma cópia original disponível para compartilhamento. Se houver necessidade de retenção interna, definir separação de acesso, finalidade e prazo antes de implementar. | Segurança, Storage/Dados e Produto |
| **6. O que fazer com PDF assinado ou protegido?** | Recusar quando a transformação invalidar assinatura ou não puder ser feita sem afetar a proteção MIP. Não liberar silenciosamente o original sem marca. | Segurança, responsável MIP e Produto |
| **7. O que fazer se a marca falhar?** | Bloquear o compartilhamento, limpar objetos parciais e apresentar erro compreensível. Exceções devem ser formalmente autorizadas e auditadas. | Segurança, Produto e Operação |
| **8. Quais dados de controle guardar?** | Guardar estado da transformação e versão da regra; avaliar checksum do arquivo final. Não registrar conteúdo do documento, tokens nem links temporários em logs. | Segurança, Dados/DB e Auditoria |
| **9. Qual tempo de processamento é aceitável?** | Medir arquivos representativos e definir limites de tamanho, páginas, dimensões e duração. Manter processamento durante o envio somente se atender à experiência e capacidade operacional; caso contrário, avaliar fila. | Operação, Produto e Engenharia |
| **10. Bibliotecas e implantação** | Engenharia avalia compatibilidade, licença e segurança das bibliotecas antes de escolhê-las. Liberar primeiro em ambiente controlado, com métricas e plano de pausa que não permita envio sem marca. | Engenharia, Licenciamento, Segurança e Operação |
| **11. Estimativa e prioridade** | Reestimar depois das decisões e de uma prova técnica; as estimativas atuais são preliminares e divergentes. | Produto/PO e Engenharia |

## Impactos que precisam ser considerados

- **Para quem envia:** alguns formatos podem ser recusados; PDF e imagens serão alterados antes do compartilhamento. Erros devem explicar como corrigir ou reenviar.
- **Para quem recebe:** receberá a versão marcada. Em PDF assinado, a alteração pode invalidar a assinatura; por isso é necessária uma regra clara.
- **Para operação:** a transformação aumenta o tempo e o uso de recursos do envio. Arquivos grandes exigem limites e monitoramento.
- **Para segurança e privacidade:** rotas alternativas, arquivos antigos e links de download também precisam respeitar a política; não basta marcar apenas o formulário principal.
- **Para planejamento:** a implementação depende das decisões acima, da validação técnica e da revisão de todos os caminhos de upload e download.

## Aprovação executiva

Para cada tema, indique **“aprovar recomendação”**, descreva a alternativa ou registre **“em avaliação”** com responsável e previsão de retorno.

```text
Decisões aprovadas / alternativas propostas: ___

Produto — responsável e parecer: ___
Segurança — responsável e parecer: ___
Privacidade — responsável e parecer: ___
MIP — responsável e parecer: ___
Operação/Storage — responsável e parecer: ___
Engenharia/Licenciamento — responsável e parecer: ___

Itens em avaliação, responsáveis e previsão de retorno: ___
Prioridade para o negócio: ___
Data da decisão: ___
```

## Próximo passo

Após o retorno, a equipe consolidará as respostas no documento detalhado, atualizará a especificação técnica e transformará as decisões aprovadas em histórias de backlog e critérios de aceite. Decisões ainda abertas serão tratadas como bloqueios de escopo — não como autorização implícita.
