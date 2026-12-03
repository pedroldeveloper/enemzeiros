import type { PracticeQuestion } from '../data/questions';

const API_ROOT = 'https://api.enem.dev/v1';
const DATABASE_NAME = 'enemzeiros-question-bank';
const DATABASE_VERSION = 1;
const STORE_NAME = 'questions';
const API_PAGE_SIZE = 50;
const API_REQUEST_INTERVAL_MS = 1200;
export const HISTORICAL_YEARS = Array.from({ length: 15 }, (_, index) => 2009 + index);

export type QuestionBankProgress = {
  year: number;
  completedYears: number;
  totalYears: number;
  questionCount: number;
};

type ApiAlternative = { letter?: unknown; text?: unknown; file?: unknown; isCorrect?: unknown };
type ApiQuestion = {
  title?: unknown;
  index?: unknown;
  discipline?: unknown;
  language?: unknown;
  year?: unknown;
  context?: unknown;
  files?: unknown;
  correctAlternative?: unknown;
  alternativesIntroduction?: unknown;
  alternatives?: unknown;
};
type ApiResponse = { metadata?: { limit?: number; offset?: number; total?: number; hasMore?: boolean }; questions?: ApiQuestion[] };

function openQuestionDatabase(): Promise<IDBDatabase> {
  if (!('indexedDB' in window)) return Promise.reject(new Error('O armazenamento local deste navegador não está disponível.'));
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('Não foi possível abrir o banco de questões neste navegador.'));
  });
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error ?? new Error('Falha ao gravar o banco de questões.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('A gravação do banco de questões foi cancelada.'));
  });
}

export async function getCachedQuestionBank(): Promise<PracticeQuestion[]> {
  const database = await openQuestionDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).getAll() as IDBRequest<PracticeQuestion[]>;
    const result = await new Promise<PracticeQuestion[]>((resolve, reject) => {
      request.onsuccess = () => resolve(request.result ?? []);
      request.onerror = () => reject(new Error('Não foi possível ler o banco de questões salvo.'));
    });
    return result.map(restoreOfficialClassification);
  } finally {
    database.close();
  }
}

async function cacheQuestions(items: PracticeQuestion[]) {
  const database = await openQuestionDatabase();
  try {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    items.forEach((question) => store.put(question));
    await transactionDone(transaction);
  } finally {
    database.close();
  }
}

function delay(milliseconds: number) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function asText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function plainText(value: unknown): string {
  return asText(value)
    .replace(/<br\s*\/?\s*>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])\s*>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .trim();
}

function safeImageUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !(url.hostname === 'enem.dev' || url.hostname.endsWith('.enem.dev'))) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function normalizeClassificationText(value: unknown): string {
  return (typeof value === 'string' ? value : '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('pt-BR')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeDiscipline(value: unknown): string {
  return normalizeClassificationText(value).replace(/\s+/g, '-');
}

function mapDiscipline(discipline: unknown) {
  switch (normalizeDiscipline(discipline)) {
    case 'linguagens':
    case 'languages':
    case 'linguagens-codigos':
    case 'linguagens-codigos-e-suas-tecnologias':
      return { area: 'Linguagens', subject: 'Português' };
    case 'humanas':
    case 'ciencias-humanas':
    case 'human-sciences':
    case 'ciencias-humanas-e-suas-tecnologias':
      return { area: 'Ciências Humanas', subject: 'Não classificada' };
    case 'natureza':
    case 'ciencias-natureza':
    case 'natural-sciences':
    case 'ciencias-da-natureza':
    case 'ciencias-da-natureza-e-suas-tecnologias':
      return { area: 'Ciências da Natureza', subject: 'Não classificada' };
    case 'matematica':
    case 'mathematics':
    case 'matematica-e-suas-tecnologias':
      return { area: 'Matemática', subject: 'Matemática' };
    default:
      return { area: 'ENEM', subject: 'Não classificada' };
  }
}

const SUBJECT_TERMS: Record<string, Record<string, string[]>> = {
  'Ciências da Natureza': {
    Biologia: ['biologia', 'celula', 'celulas', 'dna', 'rna', 'gene', 'genes', 'genetica', 'genetico', 'evolucao', 'selecao natural', 'biodiversidade', 'ecossistema', 'ecossistemas', 'bioma', 'biomas', 'fotossintese', 'respiracao celular', 'clorofila', 'cadeia alimentar', 'teia alimentar', 'especie', 'especies', 'virus', 'bacteria', 'bacterias', 'fungos', 'parasita', 'parasitas', 'vacina', 'imunizacao', 'anticorpo', 'anticorpos', 'sistema nervoso', 'hormonio', 'hormonios', 'reproducao', 'fecundacao', 'hereditariedade', 'organismo', 'organismos', 'polinizacao', 'ecologia', 'mitocondria', 'cloroplasto', 'tecido vegetal'],
    Física: ['fisica', 'velocidade', 'aceleracao', 'forca', 'movimento', 'energia cinetica', 'energia potencial', 'energia eletrica', 'potencia eletrica', 'trabalho mecanico', 'circuito eletrico', 'corrente eletrica', 'resistencia eletrica', 'tensao eletrica', 'voltagem', 'lei de ohm', 'frequencia', 'comprimento de onda', 'onda sonora', 'onda eletromagnetica', 'optica', 'lente', 'espelho', 'calor', 'termodinamica', 'pressao', 'densidade', 'gravidade', 'gravitação', 'inducao eletromagnetica', 'radiacao', 'impulso', 'quantidade de movimento', 'conducao termica', 'reflexao da luz', 'refracao da luz', 'potencia mecanica', 'resistividade'],
    Química: ['quimica', 'atomo', 'atomos', 'molecula', 'moleculas', 'elemento quimico', 'tabela periodica', 'ligacao quimica', 'reacao quimica', 'equacao quimica', 'substancia', 'substancias', 'solucao aquosa', 'soluto', 'solvente', 'concentracao', 'estequiometria', 'ph', 'acido', 'acidos', 'base', 'bases', 'neutralizacao', 'combustao', 'oxidacao', 'reducao', 'eletroquimica', 'polimero', 'polimeros', 'hidrocarboneto', 'hidrocarbonetos', 'isomeria', 'saponificacao', 'etanol', 'destilacao', 'separacao de misturas', 'reagente', 'reagentes', 'produto da reacao', 'equilibrio quimico', 'ligacao ionica', 'ligacao covalente', 'titulacao'],
  },
  'Ciências Humanas': {
    Geografia: ['geografia', 'cartografia', 'mapa', 'escala cartografica', 'latitude', 'longitude', 'coordenadas geograficas', 'fuso horario', 'relevo', 'clima', 'bioma', 'bacia hidrografica', 'urbanizacao', 'metropole', 'territorio', 'territorial', 'geopolitica', 'fronteira', 'agricultura', 'agronegocio', 'espaco rural', 'espaco urbano', 'populacao', 'migracao', 'migracoes', 'globalizacao', 'desmatamento', 'amazonia', 'cerrado', 'caatinga', 'vegetacao', 'demografia', 'rede urbana', 'desertificacao', 'continente', 'meridiano', 'placas tectonicas', 'aquecimento global', 'mudanca climatica', 'uso do solo', 'fuso horario', 'pirâmide etaria', 'pirâmide populacional'],
    História: ['historia', 'historico', 'colonizacao', 'colonial', 'colonia', 'escravidao', 'escravizado', 'abolição', 'imperio', 'republica', 'revolucao', 'ditadura', 'golpe', 'guerra', 'civilizacao', 'medieval', 'feudalismo', 'antigo regime', 'iluminismo', 'renascimento', 'reforma protestante', 'independencia', 'monarquia', 'imperador', 'capitania', 'bandeirante', 'abolicionismo', 'guerra fria', 'revolta', 'mercantilismo', 'imperialismo', 'segunda guerra mundial', 'primeira guerra mundial', 'idade media', 'idade moderna', 'idade contemporanea', 'movimento abolicionista', 'regime militar'],
    Sociologia: ['sociologia', 'sociologo', 'sociologica', 'sociedade', 'cultura', 'desigualdade social', 'classe social', 'classes sociais', 'estratificacao social', 'divisao social do trabalho', 'anomia', 'alienacao', 'ideologia', 'movimento social', 'movimentos sociais', 'cidadania', 'industria cultural', 'consumo', 'capitalismo', 'racismo', 'genero', 'identidade social', 'marx', 'durkheim', 'weber', 'bourdieu', 'fato social', 'mais valia', 'luta de classes', 'controle social', 'instituicao social', 'etnocentrismo', 'relativismo cultural'],
    Filosofia: ['filosofia', 'filosofico', 'filosofo', 'etica', 'moral', 'epistemologia', 'metafisica', 'socrates', 'platao', 'aristoteles', 'kant', 'nietzsche', 'descartes', 'rousseau', 'hobbes', 'locke', 'maquiavel', 'foucault', 'hegel', 'epicuro', 'estoicismo', 'contratualismo', 'utilitarismo', 'ceticismo', 'virtude', 'imperativo categorico', 'mito da caverna', 'existencialismo', 'livre arbitrio', 'estado de natureza', 'teoria do conhecimento', 'razao', 'justica', 'verdade'],
  },
};

function classifyPracticeSubject(area: string, content: string, language?: string): string {
  const normalized = normalizeClassificationText(content);
  if (area === 'Matemática') return 'Matemática';
  if (area === 'Linguagens') {
    const normalizedLanguage = normalizeClassificationText(language);
    if (normalizedLanguage.includes('ingles') || normalizedLanguage.includes('english')) return 'Inglês';
    if (normalizedLanguage.includes('espanhol') || normalizedLanguage.includes('spanish')) return 'Espanhol';
    return 'Português';
  }
  const categories = SUBJECT_TERMS[area];
  if (!categories) return 'Não classificada';
  const padded = ' ' + normalized + ' ';
  const scores = Object.entries(categories).map(([subject, terms]) => ({
    subject,
    score: terms.reduce((total, term) => total + (padded.includes(' ' + normalizeClassificationText(term) + ' ') ? 1 : 0), 0),
  })).sort((a, b) => b.score - a.score);
  if (scores[0]?.score && scores[0].score > (scores[1]?.score ?? 0)) return scores[0].subject;
  return 'Não classificada';
}

function restoreOfficialClassification(question: PracticeQuestion): PracticeQuestion {
  if (question.source !== 'official_reference') return question;
  const discipline = question.topicId.match(/^enem-\d{4}-(.+)$/i)?.[1];
  if (!discipline) return question;
  const { area } = mapDiscipline(discipline);
  if (area === 'ENEM') return question;
  const content = [question.prompt, question.alternativesIntroduction, ...question.options].filter(Boolean).join(' ');
  return { ...question, area, subject: classifyPracticeSubject(area, content, question.language) };
}

function mapApiQuestion(item: ApiQuestion, year: number): PracticeQuestion | null {
  const alternatives = Array.isArray(item.alternatives) ? item.alternatives as ApiAlternative[] : [];
  if (alternatives.length !== 5 || !Number.isInteger(item.index)) return null;
  const correctLetter = asText(item.correctAlternative).toLocaleUpperCase('pt-BR');
  const answerIndex = alternatives.findIndex((alternative) => alternative.isCorrect === true || asText(alternative.letter).toLocaleUpperCase('pt-BR') === correctLetter);
  const options = alternatives.map((alternative) => plainText(alternative.text) || (safeImageUrl(alternative.file) ? 'Alternativa ilustrada' : ''));
  if (answerIndex < 0 || options.some((option) => !option)) return null;

  const { area } = mapDiscipline(item.discipline);
  const questionNumber = Number(item.index);
  const context = plainText(item.context);
  const alternativesIntroduction = plainText(item.alternativesIntroduction);
  const title = plainText(item.title) || `Questão ${questionNumber} — ENEM ${year}`;
  const prompt = [context || title, alternativesIntroduction].filter(Boolean).join('\n\n').slice(0, 15_500);
  const imageUrls = Array.isArray(item.files) ? item.files.map(safeImageUrl).filter((url): url is string => Boolean(url)).slice(0, 8) : [];
  const optionImages = alternatives.map((alternative) => safeImageUrl(alternative.file));
  const language = asText(item.language);
  const subject = classifyPracticeSubject(area, [title, context, alternativesIntroduction, ...options].filter(Boolean).join(' '), language);

  return {
    id: `enem-${year}-${questionNumber}${language ? `-${language}` : ''}`,
    area,
    subject,
    topicId: `enem-${year}-${String(item.discipline ?? 'geral')}`,
    difficulty: 'Não classificada',
    source: 'official_reference',
    prompt,
    options,
    answerIndex,
    explanation: '',
    distractorNotes: [],
    examYear: year,
    questionNumber,
    ...(language && { language }),
    ...(alternativesIntroduction && { alternativesIntroduction }),
    ...(imageUrls.length && { imageUrls }),
    ...(optionImages.some(Boolean) && { optionImages }),
    sourceUrl: `https://www.gov.br/inep/pt-br/areas-de-atuacao/avaliacao-e-exames-educacionais/enem/provas-e-gabaritos/${year}`,
  };
}

async function fetchYear(year: number): Promise<PracticeQuestion[]> {
  const questions: PracticeQuestion[] = [];
  let offset = 0;
  let hasMore = true;
  let requests = 0;

  while (hasMore && requests < 10) {
    if (requests > 0) await delay(API_REQUEST_INTERVAL_MS);
    const url = new URL(`${API_ROOT}/exams/${year}/questions`);
    url.searchParams.set('limit', String(API_PAGE_SIZE));
    url.searchParams.set('offset', String(offset));
    let response: Response | null = null;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        response = await fetch(url);
      } catch {
        throw new Error(`Não foi possível conectar à fonte de questões para a prova ${year}. Confira a internet e tente de novo.`);
      }
      if (response.status !== 429) break;
      const retryAfter = Number(response.headers.get('Retry-After'));
      if (attempt < 3) {
        await delay(Math.max(API_REQUEST_INTERVAL_MS, Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : API_REQUEST_INTERVAL_MS * (attempt + 1)));
      }
    }
    requests += 1;
    if (!response?.ok) {
      if (response?.status === 429) throw new Error(`A fonte limitou as consultas da prova ${year}. Aguarde alguns segundos e tente de novo; as questões já baixadas foram preservadas.`);
      const errorBody = await response?.clone().json().catch(() => null) as { error?: { message?: string } } | null;
      const detail = errorBody?.error?.message;
      throw new Error(`A fonte recusou a prova ${year} (HTTP ${response?.status ?? 'desconhecido'}).${detail ? ` ${detail}` : ' Tente novamente em alguns instantes.'}`);
    }

    const result = await response.json() as ApiResponse;
    const batch = (Array.isArray(result.questions) ? result.questions : [])
      .map((item) => mapApiQuestion(item, year))
      .filter((item): item is PracticeQuestion => item !== null);
    if (batch.length) {
      questions.push(...batch);
      offset += Array.isArray(result.questions) ? result.questions.length : batch.length;
    }
    hasMore = result.metadata?.hasMore === true && batch.length > 0;
  }

  if (!questions.length) throw new Error(`Nenhuma questão válida foi recebida para ${year}. O restante do acervo foi preservado.`);
  return questions;
}

export async function downloadHistoricalQuestionBank(onProgress: (progress: QuestionBankProgress) => void): Promise<PracticeQuestion[]> {
  const cached = await getCachedQuestionBank();
  const cachedYears = new Set(cached.map((question) => question.examYear).filter((year): year is number => typeof year === 'number'));
  let completedYears = 0;
  let questionCount = cached.length;
  let previousYearWasDownloaded = false;

  for (const year of HISTORICAL_YEARS) {
    if (cachedYears.has(year)) {
      completedYears += 1;
      onProgress({ year, completedYears, totalYears: HISTORICAL_YEARS.length, questionCount });
      continue;
    }
    if (previousYearWasDownloaded) await delay(1100);
    const downloaded = await fetchYear(year);
    await cacheQuestions(downloaded);
    questionCount += downloaded.length;
    completedYears += 1;
    previousYearWasDownloaded = true;
    onProgress({ year, completedYears, totalYears: HISTORICAL_YEARS.length, questionCount });
  }

  return getCachedQuestionBank();
}
