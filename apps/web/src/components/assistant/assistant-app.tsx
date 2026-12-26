"use client";

import {
  Alert,
  Button,
  Dialog,
  ErrorState,
  IconButton,
  Input,
  LoadingState,
  Textarea,
} from "@verasjuris/ui";
import {
  Brain,
  Copy,
  Download,
  FileText,
  FolderPlus,
  Globe,
  History,
  AudioLines,
  Mic,
  Paperclip,
  Pencil,
  Plus,
  Send,
  Share2,
  Square,
  Star,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  Workflow,
  X,
  Zap,
} from "lucide-react";
import { findAiModule } from "@verasjuris/validation";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  assistant,
  downloadUrl,
  type AssistantOverview,
  type ChatMessage,
  type Conversation,
  type Project,
} from "../../lib/assistant-app";
import { createDocument, uploadDocumentVersion } from "../../lib/documents";
import { hubError, isApiFailure } from "../../lib/integration-hub";
import { VoiceTalk } from "./voice-talk";
import { useOrgContext } from "../../lib/use-org-context";
import { useLocale } from "../locale-provider";
import { ActionCard } from "./action-card";
import { Chart } from "./chart";
import { Markdown } from "./markdown";
import { Quiz } from "./quiz";

const ACCEPT = ".pdf,.docx,.xlsx,.pptx,.csv,.txt,.md,.png,.jpg,.jpeg,.webp";
const AUDIO = [".mp3", ".m4a", ".wav", ".webm"];
/** A gravação vai em partes: o servidor aceita até 4 MB por vez. */
const SEGMENT_MS = 240_000;
const IDEAS = [
  "Quais são os meus prazos desta semana?",
  "Escreva um contrato de honorários em Word",
  "Resuma o documento que vou anexar",
  "Pesquise a regra atual de prazo para contestação no CPC",
];
const LANGUAGES = { "pt-BR": "pt", "en-US": "en", "es-ES": "es" } as const;
type ChatLocale = keyof typeof LANGUAGES;
type Attachment = { id: string; name: string };

const extension = (file: File) => file.name.split(".").pop()?.toLowerCase() ?? "";

export function AssistantApp() {
  const { orgId, ready } = useOrgContext();
  const { locale } = useLocale();
  const lang: ChatLocale = locale in LANGUAGES ? (locale as ChatLocale) : "pt-BR";
  const inputId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const stopRecording = useRef<(() => void) | null>(null);
  const [data, setData] = useState<AssistantOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [specialist, setSpecialist] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Attachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [web, setWeb] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [side, setSide] = useState(false);
  const [search, setSearch] = useState("");
  const [dialog, setDialog] = useState<"memory" | "project" | null>(null);
  const [editing, setEditing] = useState<Project | null>(null);
  const [talking, setTalking] = useState(false);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [rated, setRated] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    if (!orgId) return;
    const res = await assistant.overview(orgId);
    if (isApiFailure(res)) setError(hubError(res));
    else setData(res);
  }, [orgId]);
  useEffect(() => void load(), [load]);

  const open = useCallback(
    async (id: string) => {
      if (!orgId) return;
      setSide(false);
      setError(null);
      const res = await assistant.messages(orgId, id);
      if (isApiFailure(res)) return setError(hubError(res));
      setActive(id);
      setSpecialist(data?.conversations.find((item) => item.id === id)?.specialist ?? null);
      setMessages(res.items);
    },
    [orgId, data],
  );
  const arrived = useRef(false);
  useEffect(() => {
    if (!data || arrived.current) return;
    arrived.current = true;
    const params = new URLSearchParams(window.location.search);
    const wanted = params.get("conversa");
    if (wanted) void open(wanted);
    const wantedModule = params.get("especialista");
    if (wantedModule && data.modules.includes(wantedModule)) {
      setSpecialist(wantedModule);
      setWeb(findAiModule(wantedModule)?.web ?? false);
    }
    if (params.has("voz")) setTalking(true);
    const question = params.get("pergunta");
    if (question) setText(question.slice(0, 4_000));
  }, [data, open]);

  const count = messages.length;
  useEffect(() => {
    if (count || sending) endRef.current?.scrollIntoView({ block: "end" });
  }, [count, sending]);
  useEffect(() => () => window.speechSynthesis?.cancel(), []);

  function fresh(project: string | null = null, sku: string | null = null) {
    setActive(null);
    setSpecialist(sku);
    setWeb(sku ? (findAiModule(sku)?.web ?? false) : false);
    setMessages([]);
    setProjectId(project);
    setSide(false);
    setError(null);
    document.getElementById(inputId)?.focus();
  }

  async function attach(list: FileList | File[] | null) {
    if (!list?.length || !orgId) return;
    setUploading(true);
    setError(null);
    for (const file of [...list].slice(0, 5 - files.length)) {
      if (specialist === "AI_VOZ" && AUDIO.includes(`.${extension(file)}`)) {
        await transcribeFile(file);
        continue;
      }
      if (!ACCEPT.split(",").includes(`.${extension(file)}`)) {
        setError(
          `${file.name}: tipo não aceito. Use PDF, Word, Excel, PowerPoint, texto ou imagem.`,
        );
        continue;
      }
      if (file.size > 15 * 1024 * 1024) {
        setError(`${file.name} passa de 15 MB.`);
        continue;
      }
      const created = await createDocument(orgId, {
        title: file.name.replace(/\.[^.]+$/, "").slice(0, 200) || "Arquivo",
        ownerType: "organization",
        ownerId: orgId,
        status: "active",
      });
      if (isApiFailure(created)) {
        setError(created.error?.message ?? "Não foi possível enviar.");
        continue;
      }
      const sent = await uploadDocumentVersion(orgId, created.document.id, file);
      if (isApiFailure(sent)) setError(sent.error?.message ?? "Não foi possível enviar.");
      else setFiles((now) => [...now, { id: created.document.id, name: file.name }]);
    }
    setUploading(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function transcribeFile(file: File) {
    if (!orgId) return;
    if (file.size > 4 * 1024 * 1024) {
      setError(`${file.name} passa de 4 MB. Divida o áudio ou grave por aqui.`);
      return;
    }
    const type = { mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav", webm: "audio/webm" }[
      extension(file)
    ]!;
    const res = await assistant.transcribe(orgId, new Blob([file], { type }), 0, LANGUAGES[lang]);
    if (isApiFailure(res)) setError(hubError(res));
    else setText((now) => [now, res.text].filter(Boolean).join("\n\n"));
  }

  /** Devolve a resposta, ou nulo quando não foi (o motivo aparece na tela). */
  async function send(spoken?: string): Promise<string | null> {
    const content = (spoken ?? text).trim();
    if (!orgId || !content || sending || (uploading && !spoken)) return null;
    setSending(true);
    setError(null);
    const sentFiles = files;
    const local: ChatMessage = {
      id: `local-${messages.length}`,
      role: "user",
      content,
      createdAt: new Date().toISOString(),
      attachments: sentFiles,
      files: [],
      charts: [],
      quizzes: [],
      links: [],
      sources: [],
      actions: [],
    };
    setMessages((now) => [...now, local]);
    setText("");
    setFiles([]);
    const res = await assistant.send(orgId, {
      ...(active ? { conversationId: active } : {}),
      ...(!active && projectId ? { projectId } : {}),
      ...(!active && specialist ? { specialist } : {}),
      content,
      documentIds: sentFiles.map((file) => file.id),
      webSearch: web,
      advanced,
      locale: lang,
      idempotencyKey: crypto.randomUUID(),
    });
    setSending(false);
    if (isApiFailure(res)) {
      setError(hubError(res));
      setMessages((now) => now.filter((item) => item.id !== local.id));
      if (!spoken) setText(content);
      setFiles(sentFiles);
      if (spoken) throw new Error(hubError(res));
      return null;
    }
    setMessages((now) => [...now, res.message]);
    setData((now) => (now ? { ...now, credits: res.credits } : now));
    if (!active) {
      setActive(res.conversationId);
      void load();
    }
    return res.message.content;
  }

  async function record() {
    if (recording) return stopRecording.current?.();
    if (!orgId) return;
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError("Permita o microfone no navegador para falar.");
      return;
    }
    const type = ["audio/webm", "audio/mp4"].find((item) => MediaRecorder.isTypeSupported(item));
    const until = Date.now() + (specialist === "AI_VOZ" ? 3_600_000 : 300_000);
    // Quem para a gravação é a pessoa ou o tempo máximo; no meio, só troca de parte.
    let finished = false;
    let queue = Promise.resolve();
    const finish = () => {
      finished = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
    };
    stopRecording.current = finish;
    const next = () => {
      const media = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const chunks: Blob[] = [];
      const started = Date.now();
      const limit = window.setTimeout(
        () => {
          if (Date.now() >= until) finished = true;
          if (media.state === "recording") media.stop();
        },
        Math.max(1_000, Math.min(SEGMENT_MS, until - started)),
      );
      media.ondataavailable = (event) => chunks.push(event.data);
      media.onstop = () => {
        window.clearTimeout(limit);
        const seconds = (Date.now() - started) / 1_000;
        if (finished) {
          for (const track of stream.getTracks()) track.stop();
          setRecording(false);
          setUploading(true);
        } else next();
        // Em fila, para o texto sair na ordem da fala.
        queue = queue.then(async () => {
          const res = await assistant.transcribe(
            orgId!,
            new Blob(chunks, { type: type ?? "audio/webm" }),
            seconds,
            LANGUAGES[lang],
          );
          if (isApiFailure(res)) setError(hubError(res));
          else setText((now) => [now, res.text].filter(Boolean).join(" "));
        });
        if (finished) void queue.finally(() => setUploading(false));
      };
      recorder.current = media;
      media.start();
    };
    next();
    setRecording(true);
  }

  function speak(message: ChatMessage) {
    window.speechSynthesis.cancel();
    if (speaking === message.id) return setSpeaking(null);
    const speech = new SpeechSynthesisUtterance(message.content.replace(/[*#`_|>]/g, " "));
    speech.lang = lang;
    speech.onend = () => setSpeaking(null);
    setSpeaking(message.id);
    window.speechSynthesis.speak(speech);
  }

  function exportConversation() {
    const body = messages
      .map((item) => `${item.role === "user" ? "Você" : "Juris One"}\n${item.content}`)
      .join("\n\n---\n\n");
    const url = URL.createObjectURL(new Blob([body], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "conversa-verasjuris.txt";
    link.click();
    URL.revokeObjectURL(url);
  }

  async function share(message: ChatMessage) {
    try {
      if (navigator.share) await navigator.share({ text: message.content });
      else await navigator.clipboard.writeText(message.content);
    } catch {
      // A pessoa fechou a janela de compartilhar.
    }
  }

  async function change(conversation: Conversation, body: Partial<Conversation>) {
    if (!orgId) return;
    const res = await assistant.update(orgId, conversation.id, body);
    if (isApiFailure(res)) setError(hubError(res));
    else void load();
  }

  async function remove(conversation: Conversation) {
    if (!orgId || !window.confirm("Apagar esta conversa? Não dá para desfazer.")) return;
    const res = await assistant.remove(orgId, conversation.id);
    if (isApiFailure(res as never)) return setError(hubError(res as never));
    if (active === conversation.id) fresh();
    void load();
  }

  if (ready && !orgId) {
    return (
      <Alert tone="info" title="Escolha uma organização">
        O assistente trabalha com os dados da organização ativa.
      </Alert>
    );
  }
  if (!data || !orgId) {
    return error ? (
      <ErrorState title="Não foi possível carregar">{error}</ErrorState>
    ) : (
      <LoadingState label="Carregando assistente" />
    );
  }

  const term = search.trim().toLowerCase();
  const list = data.conversations
    .filter(
      (item) =>
        (!projectId || item.projectId === projectId) &&
        (!term || item.title.toLowerCase().includes(term)),
    )
    .sort((a, b) => Number(b.favorite) - Number(a.favorite));
  const module = specialist ? findAiModule(specialist) : undefined;
  const project = data.projects.find((item) => item.id === projectId) ?? null;
  const price = advanced
    ? data.prices.advanced
    : web
      ? data.prices.search
      : files.length
        ? data.prices.document
        : specialist
          ? data.prices.agent
          : data.prices.chat;

  return (
    <div className={`vj-chat${side ? " is-side-open" : ""}`}>
      <aside className="vj-chat-side" aria-label="Conversas e projetos">
        <Button onClick={() => fresh(projectId)}>
          <Plus size={18} aria-hidden="true" /> Nova conversa
        </Button>
        <Input
          type="search"
          aria-label="Procurar conversa"
          placeholder="Procurar"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <section aria-labelledby="especialistas">
          <div className="vj-chat-side-head">
            <h2 id="especialistas">Especialistas</h2>
          </div>
          {data.modules.length ? (
            <ul>
              {data.modules.map((sku) => (
                <li key={sku}>
                  <button
                    type="button"
                    aria-pressed={specialist === sku}
                    onClick={() => fresh(projectId, specialist === sku ? null : sku)}
                  >
                    {findAiModule(sku)?.name ?? sku}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <a href="/app/especialistas">Ver todos</a>
        </section>
        <section aria-labelledby="projetos">
          <div className="vj-chat-side-head">
            <h2 id="projetos">Projetos</h2>
            <IconButton
              label="Novo projeto"
              onClick={() => {
                setEditing(null);
                setDialog("project");
              }}
            >
              <FolderPlus size={18} aria-hidden="true" />
            </IconButton>
          </div>
          {data.projects.length ? (
            <ul>
              {data.projects.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-pressed={projectId === item.id}
                    onClick={() => fresh(projectId === item.id ? null : item.id)}
                  >
                    {item.name}
                  </button>
                  <IconButton
                    label={`Editar projeto ${item.name}`}
                    onClick={() => {
                      setEditing(item);
                      setDialog("project");
                    }}
                  >
                    <Pencil size={16} aria-hidden="true" />
                  </IconButton>
                </li>
              ))}
            </ul>
          ) : (
            <p className="vj-meta">Junte conversas do mesmo assunto, com instruções próprias.</p>
          )}
        </section>
        <section aria-labelledby="conversas" className="vj-chat-list">
          <div className="vj-chat-side-head">
            <h2 id="conversas">{project ? project.name : "Conversas"}</h2>
          </div>
          {list.length ? (
            <ul>
              {list.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    aria-current={active === item.id ? "true" : undefined}
                    onClick={() => void open(item.id)}
                  >
                    {item.title}
                  </button>
                  <IconButton
                    label={item.favorite ? "Tirar dos favoritos" : "Favoritar"}
                    aria-pressed={item.favorite}
                    onClick={() => void change(item, { favorite: !item.favorite })}
                  >
                    <Star
                      size={16}
                      aria-hidden="true"
                      fill={item.favorite ? "currentColor" : "none"}
                    />
                  </IconButton>
                  <IconButton
                    label={`Apagar conversa ${item.title}`}
                    onClick={() => void remove(item)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </IconButton>
                </li>
              ))}
            </ul>
          ) : (
            <p className="vj-meta">Nenhuma conversa aqui.</p>
          )}
        </section>
        <div className="vj-chat-side-foot">
          <button type="button" onClick={() => setDialog("memory")}>
            <Brain size={18} aria-hidden="true" /> Memória
          </button>
          <a href="/app/juris-one/work">
            <Workflow size={18} aria-hidden="true" /> Agente e rotinas
          </a>
        </div>
      </aside>

      <section
        className="vj-chat-main"
        aria-label="Conversa"
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          void attach(event.dataTransfer.files);
        }}
      >
        <div className="vj-chat-bar">
          <IconButton
            label="Conversas e projetos"
            aria-expanded={side}
            className="vj-icon-button vj-chat-toggle"
            onClick={() => setSide((now) => !now)}
          >
            {side ? <X size={20} aria-hidden="true" /> : <History size={20} aria-hidden="true" />}
          </IconButton>
          <p>
            <a href="/app/assinatura">
              {(data.credits.monthlyLeft + data.credits.extra).toLocaleString("pt-BR")} créditos
            </a>
            {module ? ` · ${module.name}` : ""}
            {project ? ` · ${project.name}` : ""}
          </p>
          {messages.length ? (
            <IconButton label="Baixar conversa" onClick={exportConversation}>
              <Download size={18} aria-hidden="true" />
            </IconButton>
          ) : null}
        </div>

        <div className="vj-chat-scroll" aria-live="polite">
          {!data.available ? (
            <Alert tone="warning" title="A IA está desligada no momento">
              Suas conversas continuam guardadas. Nenhum crédito é usado.
            </Alert>
          ) : null}
          {messages.length === 0 ? (
            <div className="vj-chat-empty">
              <h2>{module?.name ?? "Como posso ajudar?"}</h2>
              <p>
                {module?.text ??
                  "Converso, leio seus arquivos, pesquiso, escrevo documentos e deixo tarefas prontas para você confirmar."}
              </p>
              <ul>
                {(module?.ideas ?? IDEAS).map((idea) => (
                  <li key={idea}>
                    <button
                      type="button"
                      onClick={() => {
                        setText(idea);
                        if (idea.startsWith("Pesquise")) setWeb(true);
                        document.getElementById(inputId)?.focus();
                      }}
                    >
                      {idea}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {messages.map((message) => (
            <article
              key={message.id}
              className={`vj-chat-message vj-chat-${message.role}`}
              aria-label={message.role === "user" ? "Você" : "Juris One"}
            >
              {message.role === "user" ? (
                <p className="vj-chat-plain">{message.content}</p>
              ) : (
                <Markdown text={message.content} />
              )}
              {message.attachments.length ? (
                <ul className="vj-chat-files">
                  {message.attachments.map((file) => (
                    <li key={file.id}>
                      <a href={downloadUrl(orgId, file.id)}>
                        <Paperclip size={16} aria-hidden="true" /> {file.name}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
              {message.files.length ? (
                <ul className="vj-chat-files">
                  {message.files.map((file) => (
                    <li key={file.documentId}>
                      {file.format === "png" ? (
                        // biome-ignore lint/performance/noImgElement: imagem privada, servida com a sessão.
                        <img src={downloadUrl(orgId, file.documentId)} alt={file.name} />
                      ) : null}
                      <a href={downloadUrl(orgId, file.documentId)} download={file.name}>
                        <FileText size={18} aria-hidden="true" /> {file.name}
                        <Download size={16} aria-hidden="true" />
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
              {message.charts.map((chart) => (
                <Chart key={chart.titulo} chart={chart} />
              ))}
              {message.quizzes.map((quiz) => (
                <Quiz key={quiz.titulo} quiz={quiz} />
              ))}
              {message.actions.map((action) => (
                <ActionCard
                  key={action.id}
                  orgId={orgId}
                  action={action}
                  onChange={(next) =>
                    setMessages((now) =>
                      now.map((item) =>
                        item.id === message.id
                          ? {
                              ...item,
                              actions: item.actions.map((a) => (a.id === next.id ? next : a)),
                            }
                          : item,
                      ),
                    )
                  }
                />
              ))}
              {message.links.length ? (
                <div className="vj-inline-actions">
                  {message.links.map((link) => (
                    <a key={link.href} className="vj-button vj-button-secondary" href={link.href}>
                      {link.label}
                    </a>
                  ))}
                </div>
              ) : null}
              {message.sources.length ? (
                <div className="vj-chat-sources">
                  <h3>Fontes</h3>
                  <ol>
                    {message.sources.map((source) => (
                      <li key={source.url}>
                        <a href={source.url} target="_blank" rel="noreferrer nofollow">
                          {source.title}
                        </a>
                      </li>
                    ))}
                  </ol>
                </div>
              ) : null}
              {message.role === "assistant" ? (
                <div className="vj-chat-tools">
                  <IconButton
                    label="Copiar resposta"
                    onClick={() => void navigator.clipboard.writeText(message.content)}
                  >
                    <Copy size={16} aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    label={speaking === message.id ? "Parar leitura" : "Ouvir resposta"}
                    aria-pressed={speaking === message.id}
                    onClick={() => speak(message)}
                  >
                    <Volume2 size={16} aria-hidden="true" />
                  </IconButton>
                  <IconButton label="Compartilhar" onClick={() => void share(message)}>
                    <Share2 size={16} aria-hidden="true" />
                  </IconButton>
                  {(["positive", "negative"] as const).map((rating) => (
                    <IconButton
                      key={rating}
                      label={rating === "positive" ? "Resposta boa" : "Resposta ruim"}
                      aria-pressed={rated[message.id] === rating}
                      onClick={() => {
                        setRated((now) => ({ ...now, [message.id]: rating }));
                        void assistant.feedback(orgId, message.id, rating);
                      }}
                    >
                      {rating === "positive" ? (
                        <ThumbsUp size={16} aria-hidden="true" />
                      ) : (
                        <ThumbsDown size={16} aria-hidden="true" />
                      )}
                    </IconButton>
                  ))}
                </div>
              ) : null}
            </article>
          ))}
          {sending ? <LoadingState label="Trabalhando na resposta" /> : null}
          <div ref={endRef} />
        </div>

        {error ? <Alert tone="error" title={error} /> : null}
        {talking && orgId ? (
          <VoiceTalk
            lang={lang}
            onClose={() => setTalking(false)}
            ask={async (said) => (await send(said)) ?? ""}
            transcribe={async (audio, seconds) => {
              const res = await assistant.transcribe(orgId, audio, seconds, LANGUAGES[lang]);
              if (isApiFailure(res)) throw new Error(hubError(res));
              return res.text;
            }}
          />
        ) : null}
        <form
          className="vj-chat-compose"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          {files.length ? (
            <ul className="vj-chat-files">
              {files.map((file) => (
                <li key={file.id}>
                  <span>
                    <Paperclip size={16} aria-hidden="true" /> {file.name}
                    <IconButton
                      label={`Tirar ${file.name}`}
                      onClick={() => setFiles((now) => now.filter((item) => item.id !== file.id))}
                    >
                      <X size={16} aria-hidden="true" />
                    </IconButton>
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <label className="vj-visually-hidden" htmlFor={inputId}>
            Mensagem
          </label>
          <textarea
            id={inputId}
            rows={2}
            maxLength={30_000}
            placeholder={recording ? "Gravando. Toque no quadrado para terminar." : "Escreva aqui"}
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                void send();
              }
            }}
          />
          <div className="vj-chat-compose-bar">
            <input
              ref={fileRef}
              type="file"
              multiple
              accept={specialist === "AI_VOZ" ? [ACCEPT, ...AUDIO].join(",") : ACCEPT}
              className="vj-visually-hidden"
              tabIndex={-1}
              aria-label="Escolher arquivos"
              onChange={(event) => void attach(event.target.files)}
            />
            <IconButton
              label="Anexar arquivo"
              disabled={uploading || files.length >= 5}
              onClick={() => fileRef.current?.click()}
            >
              <Paperclip size={20} aria-hidden="true" />
            </IconButton>
            <IconButton
              label={recording ? "Terminar gravação" : "Falar"}
              aria-pressed={recording}
              disabled={uploading}
              onClick={() => void record()}
            >
              {recording ? (
                <Square size={20} aria-hidden="true" />
              ) : (
                <Mic size={20} aria-hidden="true" />
              )}
            </IconButton>
            <button
              type="button"
              className="vj-chat-switch"
              aria-pressed={talking}
              disabled={recording}
              onClick={() => setTalking((now) => !now)}
            >
              <AudioLines size={18} aria-hidden="true" /> Conversar por voz
            </button>
            <button
              type="button"
              className="vj-chat-switch"
              aria-pressed={web}
              onClick={() => setWeb((now) => !now)}
            >
              <Globe size={18} aria-hidden="true" /> Pesquisar na internet
            </button>
            <button
              type="button"
              className="vj-chat-switch"
              aria-pressed={advanced}
              disabled={!data.advancedAllowed}
              title={data.advancedAllowed ? undefined : "Disponível nos planos pagos"}
              onClick={() => setAdvanced((now) => !now)}
            >
              <Zap size={18} aria-hidden="true" /> Modelo avançado
            </button>
            <span className="vj-meta">
              {uploading ? "Processando arquivo" : `Usa ${price} crédito${price === 1 ? "" : "s"}`}
            </span>
            <button
              type="submit"
              className="vj-button vj-button-primary vj-chat-send"
              disabled={!text.trim() || sending || uploading || !data.available}
            >
              <Send size={18} aria-hidden="true" /> Enviar
            </button>
          </div>
        </form>
        <p className="vj-meta vj-chat-note">
          A IA pode errar. Confira leis, decisões e prazos na fonte antes de usar.
        </p>
      </section>

      <MemoryDialog
        open={dialog === "memory"}
        value={data.memory}
        onClose={() => setDialog(null)}
        onSave={async (value) => {
          const res = await assistant.saveMemory(orgId, value);
          if (isApiFailure(res)) return hubError(res);
          setData({ ...data, memory: res });
          setDialog(null);
          return null;
        }}
      />
      <ProjectDialog
        key={editing?.id ?? "novo"}
        open={dialog === "project"}
        value={editing}
        onClose={() => setDialog(null)}
        onSave={async (value) => {
          const res = await assistant.saveProject(orgId, value, editing?.id);
          if (isApiFailure(res)) return hubError(res);
          setData(res);
          setDialog(null);
          return null;
        }}
        onRemove={async () => {
          if (!editing || !window.confirm("Apagar o projeto? As conversas continuam.")) return null;
          const res = await assistant.removeProject(orgId, editing.id);
          if (isApiFailure(res)) return hubError(res);
          setData(res);
          if (projectId === editing.id) setProjectId(null);
          setDialog(null);
          return null;
        }}
      />
    </div>
  );
}

function MemoryDialog({
  open,
  value,
  onClose,
  onSave,
}: {
  open: boolean;
  value: AssistantOverview["memory"];
  onClose: () => void;
  onSave: (value: AssistantOverview["memory"]) => Promise<string | null>;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) setDraft(value);
  }, [open, value]);
  return (
    <Dialog open={open} title="Memória" onClose={onClose}>
      <form
        className="vj-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          setError(await onSave(draft));
        }}
      >
        <label className="vj-check">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(event) => setDraft({ ...draft, enabled: event.target.checked })}
          />
          Usar a memória nas respostas
        </label>
        <label className="vj-stack" htmlFor="memoria">
          O que lembrar sobre você
          <Textarea
            id="memoria"
            rows={8}
            maxLength={6_000}
            value={draft.content}
            placeholder="Ex.: atuo com direito do trabalho em João Pessoa. Prefiro respostas curtas."
            onChange={(event) => setDraft({ ...draft, content: event.target.value })}
          />
        </label>
        {error ? <Alert tone="error" title={error} /> : null}
        <div className="vj-inline-actions">
          <Button type="submit">Salvar</Button>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

function ProjectDialog({
  open,
  value,
  onClose,
  onSave,
  onRemove,
}: {
  open: boolean;
  value: Project | null;
  onClose: () => void;
  onSave: (value: { name: string; instructions: string }) => Promise<string | null>;
  onRemove: () => Promise<string | null>;
}) {
  const [name, setName] = useState(value?.name ?? "");
  const [instructions, setInstructions] = useState(value?.instructions ?? "");
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog open={open} title={value ? "Editar projeto" : "Novo projeto"} onClose={onClose}>
      <form
        className="vj-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          setError(await onSave({ name, instructions }));
        }}
      >
        <label className="vj-stack" htmlFor="projeto-nome">
          Nome
          <Input
            id="projeto-nome"
            required
            minLength={2}
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="vj-stack" htmlFor="projeto-instrucoes">
          Instruções para a IA (opcional)
          <Textarea
            id="projeto-instrucoes"
            rows={6}
            maxLength={6_000}
            value={instructions}
            placeholder="Ex.: contexto do caso, tom do texto, o que evitar."
            onChange={(event) => setInstructions(event.target.value)}
          />
        </label>
        {error ? <Alert tone="error" title={error} /> : null}
        <div className="vj-inline-actions">
          <Button type="submit">Salvar</Button>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          {value ? (
            <Button variant="danger" onClick={async () => setError(await onRemove())}>
              Apagar
            </Button>
          ) : null}
        </div>
      </form>
    </Dialog>
  );
}
