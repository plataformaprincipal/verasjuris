import { choice, day, doc, guide, long, service, text } from "./build.js";
import type { AssistedGuide } from "./schema.js";

/** Nuvem e agenda sem cadastro no provedor: a pessoa usa a própria conta, no próprio site. */
const cloud = (key: string, name: string, url: string, share: string) =>
  guide(
    key,
    "Administrativo",
    [url],
    [
      service(
        "guardar",
        `Guardar documento no ${name}`,
        "Leve um documento do VerasJuris para a sua nuvem, com nome padronizado.",
        url,
        {
          buttonLabel: `Abrir o ${name}`,
          questions: [
            text("cliente", "Cliente ou caso"),
            text("documento", "Tipo de documento"),
            day("data", "Data do documento", { optional: true }),
          ],
          documents: [doc("arquivo", "Arquivo que vai para a nuvem")],
          steps: [
            "Baixe o arquivo em Documentos.",
            `Abra o ${name} com a sua conta e entre na pasta do cliente.`,
            "Arraste o arquivo para a pasta e use o nome abaixo.",
            share,
          ],
          template: "Cliente: {{cliente}}\nDocumento: {{documento}}\nData: {{data}}",
        },
      ),
      service(
        "trazer",
        `Trazer arquivo do ${name}`,
        "Coloque no caso um arquivo que está na sua nuvem.",
        url,
        {
          buttonLabel: `Abrir o ${name}`,
          documents: [doc("arquivo", "Arquivo baixado da nuvem")],
          steps: [
            `Abra o ${name} e baixe o arquivo.`,
            "Volte aqui e use Guardar arquivo, em Documentos.",
            "Ligue o pedido ao caso, no fim desta página.",
          ],
        },
      ),
    ],
    ["Documento de cliente é sigiloso. Não crie link aberto para qualquer pessoa."],
  );

export const FILE_GUIDES: readonly AssistedGuide[] = [
  cloud(
    "google_drive",
    "Google Drive",
    "https://drive.google.com",
    "Em Compartilhar, libere só para quem precisa, pelo e-mail.",
  ),
  cloud(
    "onedrive",
    "OneDrive",
    "https://onedrive.live.com",
    "Em Compartilhar, escolha pessoas específicas.",
  ),
  cloud(
    "dropbox",
    "Dropbox",
    "https://www.dropbox.com/home",
    "Em Compartilhar, convide pelo e-mail em vez de copiar o link.",
  ),
  guide(
    "google_calendar",
    "Administrativo",
    ["https://calendar.google.com"],
    [
      service(
        "evento",
        "Pôr compromisso na agenda",
        "Audiência, reunião ou prazo. O evento abre preenchido no Google e você só confirma.",
        "https://calendar.google.com/calendar/render?action=TEMPLATE&text={{hora}}%20{{titulo}}&dates={{data}}/{{data}}&location={{local}}&details={{detalhes}}",
        {
          buttonLabel: "Criar no Google Calendário",
          questions: [
            text("titulo", "Compromisso", { help: "Ex.: Audiência, processo 0800001-22.2026" }),
            day("data", "Data"),
            text("hora", "Horário", { optional: true, help: "Ex.: 14h30" }),
            text("local", "Local ou link", { optional: true }),
            long("detalhes", "Observações", {
              optional: true,
              help: "Evite dados sigilosos: a agenda pode estar compartilhada.",
            }),
            choice("aviso", "Quando quer ser lembrado?", [
              "1 dia antes",
              "3 dias antes",
              "1 semana antes",
            ]),
          ],
          steps: [
            "Responda às perguntas e toque no botão. O evento abre preenchido, como dia inteiro.",
            "Ajuste o horário e o lembrete no Google.",
            "Toque em Salvar.",
          ],
          template: [
            "Compromisso: {{titulo}}",
            "Data: {{data}}",
            "Horário: {{hora}}",
            "Local: {{local}}",
            "Lembrete: {{aviso}}",
            "Observações: {{detalhes}}",
          ].join("\n"),
        },
      ),
    ],
    ["Os prazos do VerasJuris continuam avisando por aqui, mesmo sem a agenda."],
  ),
];
