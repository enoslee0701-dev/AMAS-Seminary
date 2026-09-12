
import { GoogleGenAI } from "@google/genai";

let _ai: GoogleGenAI | null = null;
const getAi = (): GoogleGenAI | null => {
  if (_ai) return _ai;
  const apiKey = process.env.API_KEY;
  if (!apiKey) return null;
  _ai = new GoogleGenAI({ apiKey });
  return _ai;
};

/**
 * 一次问答的结果。**成败分开，措辞归界面。**
 *
 * 原来无论成败都回一个字符串：
 *
 * ```
 * 没配密钥  一段叫人去改配置文件、重启开发服务器的提示 —— 说给开发看的，
 *           却发到了学员眼前
 * 抛异常    「连接错误：无法连接到某个数据库」—— 并没有那样一个库，
 *           连不上的是模型接口
 * 空回复    「抱歉，我现在无法生成回应。」
 * ```
 *
 * 界面把它们原样塞进答复卡片，底下还跟着「注：AI 生成内容仅供学术参考」——
 * 一条系统错误被署名成了 AI 的神学回答。现在只回结构化结果。
 */
export type AiAnswer =
  | { ok: true; text: string }
  | { ok: false; reason: 'not-configured' | 'error' | 'empty' };

/**
 * 失败的那一支。
 *
 * 本仓 tsconfig 没开 strictNullChecks，`if (answer.ok)` 收窄不了联合类型
 * （services/apiResult 的 `failed()` 就是为这个存在的）。用同一套写法。
 */
export function aiFailed(a: AiAnswer): a is Extract<AiAnswer, { ok: false }> {
  return a.ok !== true;
}

export const generateTheologicalResponse = async (
  query: string,
  context: 'general' | 'devotional' | 'scripture' = 'general'
): Promise<AiAnswer> => {
  try {
    let systemInstruction = "";

    switch (context) {
      case 'devotional':
        systemInstruction = "你是一所亚洲宣教神学院的精神导师和牧师。根据用户的输入提供简短、鼓励性的灵修思想。请包含一段经文引用。请使用简体中文回答。";
        break;
      case 'scripture':
        systemInstruction = "你是一个精准的圣经查询助手。请仅返回请求的经文内容，按节排列，格式为'节数 经文内容'。不要包含任何标题、解释、问候语或结束语。确保准确引用和合本圣经。";
        break;
      case 'general':
      default:
        systemInstruction = "你是亚洲宣教神学院 (AMAS) 的专家神学导师。准确回答学生的神学问题，并在适当的时候引用圣经文本和历史背景。语气要学术但平易近人。请使用简体中文回答。";
        break;
    }

    const ai = getAi();
    if (!ai) return { ok: false, reason: 'not-configured' };

    // Fixed: Updated to use recommended gemini-3-flash-preview model for text tasks
    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: query,
      config: {
        systemInstruction: systemInstruction,
        temperature: context === 'scripture' ? 0.1 : 0.7, // Lower temperature for exact scripture retrieval
      }
    });

    const text = response.text?.trim();
    return text ? { ok: true, text } : { ok: false, reason: 'empty' };
  } catch (error) {
    console.error("Error calling Gemini API:", error);
    return { ok: false, reason: 'error' };
  }
};
