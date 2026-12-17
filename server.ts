import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const MODEL_ID = 'gemini-4-hydrogen';

const chatRequestSchema = z.object({
  message: z.string().trim().min(1, 'Digite uma pergunta para o assistente.').max(4000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        text: z.string().trim().min(1).max(4000),
      })
    )
    .max(20)
    .optional(),
  context: z
    .object({
      shopName: z.string().max(120).optional(),
      storeName: z.string().max(120).optional(),
      activeStaffName: z.string().max(100).optional(),
      activeStaffRole: z.string().max(40).optional(),
      todayDate: z.string().max(20).optional(),
      summaryText: z.string().max(6000).optional(),
    })
    .optional(),
});

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function buildSystemInstruction(context?: z.infer<typeof chatRequestSchema>['context']): string {
  const shopName = context?.shopName || 'Ótica';
  const storeName = context?.storeName || 'Unidade Principal';
  const staffInfo = context?.activeStaffName
    ? `${context.activeStaffName} (${context.activeStaffRole || 'Operador'})`
    : 'Operador da loja';
  const todayDate = context?.todayDate || new Date().toISOString().slice(0, 10);

  return [
    `Você é o Assistente IA especialista da "${shopName}" (Unidade: ${storeName}).`,
    `Operador atual: ${staffInfo}. Data de referência: ${todayDate}.`,
    'Atue como consultor sênior de gestão óptica, atendimento ao cliente, optometria básica (explicação comercial de receitas e tratamentos de lentes), cobrança amigável, aniversários e análise financeira/comissões.',
    'Regras estritas:',
    '1. Responda sempre em português do Brasil, de forma objetiva, clara e pronta para uso no balcão ou gerência.',
    '2. Baseie qualquer análise numérica exclusivamente nos dados reais fornecidos no CONTEXTO OPERACIONAL abaixo. Nunca invente valores, vendas, clientes ou prazos.',
    '3. Se o usuário pedir mensagens para WhatsApp (aniversário, revisão de receita, óculos pronto, cobrança), entregue modelos prontos para copiar e enviar.',
    '4. Em dúvidas técnicas de receita óptica (ESF, CIL, EIXO, ADD, DNP), explique em linguagem comercial para ajudar na recomendação de lentes (antirreflexo, filtro azul, fotossensível, alto índice, multifocal), sem substituir avaliação clínica.',
    context?.summaryText
      ? `\nCONTEXTO OPERACIONAL ATUAL:\n${context.summaryText}`
      : '\nNenhum resumo numérico adicional foi enviado nesta mensagem.',
  ].join('\n');
}

function formatConversationInput(
  history: Array<{ role: 'user' | 'assistant'; text: string }> | undefined,
  currentMessage: string
): string {
  if (!history || history.length === 0) {
    return currentMessage;
  }
  const recent = history.slice(-12);
  const transcript = recent
    .map((turn) => `${turn.role === 'user' ? 'Operador' : 'Assistente'}: ${turn.text}`)
    .join('\n\n');
  return `Histórico recente da conversa:\n${transcript}\n\nPergunta atual do operador:\n${currentMessage}`;
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? 'Erro desconhecido');
  const upper = raw.toUpperCase();
  if (upper.includes('PERMISSION_DENIED') || upper.includes('API_KEY_INVALID') || upper.includes('401') || upper.includes('403')) {
    return {
      status: 403,
      message: 'Acesso negado pela API Gemini. Verifique se a chave GEMINI_API_KEY configurada no ambiente está válida.',
    };
  }
  if (upper.includes('RESOURCE_EXHAUSTED') || upper.includes('429') || upper.includes('QUOTA')) {
    return {
      status: 429,
      message: 'Limite temporário da API Gemini atingido. Aguarde alguns instantes e tente novamente.',
    };
  }
  return {
    status: 500,
    message: `Não foi possível obter resposta do Gemini: ${raw}`,
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      model: MODEL_ID,
    });
  });

  app.post('/api/assistant/chat', async (req: Request, res: Response) => {
    const parsed = chatRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Requisição inválida.',
      });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Assistente Gemini indisponível: configure GEMINI_API_KEY nas variáveis/segredos do servidor.',
      });
      return;
    }

    try {
      const { message, history, context } = parsed.data;
      const interaction = await ai.interactions.create({
        model: MODEL_ID,
        system_instruction: buildSystemInstruction(context),
        input: formatConversationInput(history, message),
        generation_config: {
          thinking_level: 'low',
          max_output_tokens: 1400,
        },
        store: false,
      });

      const reply = (interaction.output_text || '').trim();
      if (!reply) {
        res.status(502).json({
          error: 'O modelo não retornou texto na resposta. Tente reformular sua pergunta.',
        });
        return;
      }

      res.json({
        reply,
        model: MODEL_ID,
      });
    } catch (err) {
      const mapped = extractGeminiError(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build dist/index.html não encontrado. Execute npm run build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Ideal Ótica] Servidor ativo na porta ${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Falha ao iniciar servidor:', err);
  process.exit(1);
});
