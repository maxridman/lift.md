/**
 * The message that asks a supplier for a quote (ADR-109), pure. A person copies
 * it and sends it: the CRM writes to nobody. It holds the parts and nothing
 * about the client, the building or what was paid before.
 */
export const REQUEST_LANGUAGES = ["en", "zh", "ru"] as const;
export type RequestLanguage = (typeof REQUEST_LANGUAGES)[number];

export interface RequestTextInput {
  items: readonly { name: string; code: string | null; quantity: string; unit: string }[];
  make: string | null;
  model: string | null;
  /** Safety parts are asked for with their EU declaration. */
  safety: boolean;
}

interface Phrases {
  greeting: string;
  intro: string;
  forLift: (lift: string) => string;
  partNumber: string;
  quantity: string;
  ask: string;
  questions: readonly string[];
  safety: string;
  close: string;
  /** Between a word and its value; Chinese writes its own colon. */
  colon: string;
}

const PHRASES: Record<RequestLanguage, Phrases> = {
  en: {
    greeting: "Hello,",
    intro: "We service elevators in Moldova and would like a quotation for:",
    forLift: (lift) => `For an elevator: ${lift}.`,
    partNumber: "part number",
    quantity: "quantity",
    ask: "Please write for each item:",
    questions: [
      "price per piece with the currency, for our quantity and for 5 and 10 pieces",
      "minimum order",
      "original, compatible or refurbished; please send a photo of the label",
      "warranty",
      "days until it is shipped",
      "cost and days of delivery to Chisinau, Moldova",
      "until when the price is valid",
    ],
    safety:
      "This order includes safety parts: please attach the EU declaration of conformity (Directive 2014/33/EU).",
    close: "Thank you.",
    colon: ": ",
  },
  zh: {
    greeting: "您好，",
    intro: "我们是摩尔多瓦的一家电梯维保公司，请对以下配件报价：",
    forLift: (lift) => `适用电梯：${lift}。`,
    partNumber: "配件号",
    quantity: "数量",
    ask: "请对每一项说明：",
    questions: [
      "单价及币种（按我们的数量，以及5件和10件）",
      "最小起订量",
      "原装、兼容还是翻新，并请附上标签照片",
      "质保期",
      "发货时间（天）",
      "运到摩尔多瓦基希讷乌（Chisinau, Moldova）的运费和时间",
      "报价有效期",
    ],
    safety: "本订单包含安全部件：请附上欧盟符合性声明（2014/33/EU 指令）。",
    close: "谢谢！",
    colon: "：",
  },
  ru: {
    greeting: "Здравствуйте!",
    intro: "Мы обслуживаем лифты в Молдове и просим цену на:",
    forLift: (lift) => `Для лифта: ${lift}.`,
    partNumber: "номер детали",
    quantity: "количество",
    ask: "Напишите, пожалуйста, по каждой позиции:",
    questions: [
      "цену за штуку с валютой: за наше количество, за 5 и за 10 штук",
      "минимальный заказ",
      "оригинал, совместимая или восстановленная; пришлите фото этикетки",
      "гарантию",
      "срок отгрузки в днях",
      "стоимость и срок доставки в Кишинёв, Молдова",
      "до какого дня действует цена",
    ],
    safety:
      "В заказе есть детали безопасности: приложите, пожалуйста, декларацию соответствия ЕС (Директива 2014/33/ЕС).",
    close: "Спасибо.",
    colon: ": ",
  },
};

/** The unit "buc" means nothing abroad. */
const PIECES: Record<RequestLanguage, string> = { en: "pcs", zh: "件", ru: "шт." };
const IS_PIECE = /^(?:buc|bucăți|bucati|шт|pcs?)\.?$/iu;

export function requestText(input: RequestTextInput, language: RequestLanguage): string {
  const p = PHRASES[language];
  const lift = [input.make, input.model].filter(Boolean).join(" ");
  const items = input.items.map((item, i) => {
    const unit = IS_PIECE.test(item.unit.trim()) ? PIECES[language] : item.unit;
    const parts = [
      item.name,
      ...(item.code ? [`${p.partNumber}${p.colon}${item.code}`] : []),
      `${p.quantity}${p.colon}${item.quantity} ${unit}`,
    ];
    return `${i + 1}. ${parts.join(language === "zh" ? "，" : ", ")}`;
  });
  return [
    p.greeting,
    "",
    p.intro,
    ...items,
    ...(lift ? ["", p.forLift(lift)] : []),
    "",
    p.ask,
    ...p.questions.map((q) => `- ${q}`),
    ...(input.safety ? ["", p.safety] : []),
    "",
    p.close,
  ].join("\n");
}
