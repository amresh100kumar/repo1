const expressionEl = document.querySelector("#expression");
const resultEl = document.querySelector("#result");
const historyListEl = document.querySelector("#historyList");
const memoryIndicatorEl = document.querySelector("#memoryIndicator");
const signalCanvas = document.querySelector("#signalCanvas");
const calculatorEl = document.querySelector(".app-shell");

const FUNCTIONS = new Map([
  ["sin", applyTrig(Math.sin)],
  ["cos", applyTrig(Math.cos)],
  ["tan", (value, angleMode) => {
    const radians = toRadians(value, angleMode);
    const cosine = Math.cos(radians);
    if (Math.abs(cosine) < 1e-12) throw new Error("Undefined result");
    return Math.tan(radians);
  }],
  ["log", (value) => {
    if (value <= 0) throw new Error("Log domain error");
    return Math.log10(value);
  }],
  ["ln", (value) => {
    if (value <= 0) throw new Error("Log domain error");
    return Math.log(value);
  }],
  ["sqrt", (value) => {
    if (value < 0) throw new Error("Square root domain error");
    return Math.sqrt(value);
  }],
  ["abs", Math.abs],
  ["inv", (value) => {
    if (value === 0) throw new Error("Division by zero");
    return 1 / value;
  }],
  ["square", (value) => value ** 2],
  ["cube", (value) => value ** 3],
]);

const state = {
  expression: "",
  result: "0",
  angleMode: "DEG",
  memory: 0,
  history: [],
  justCalculated: false,
};

function toRadians(value, angleMode) {
  return angleMode === "DEG" ? (value * Math.PI) / 180 : value;
}

function applyTrig(fn) {
  return (value, angleMode) => fn(toRadians(value, angleMode));
}

function scanExpression(input) {
  const rawTokens = [];
  let index = 0;

  while (index < input.length) {
    const char = input[index];

    if (/\s/.test(char)) {
      index += 1;
      continue;
    }

    if (/\d/.test(char) || char === ".") {
      const start = index;
      let dots = 0;

      while (index < input.length && /[\d.]/.test(input[index])) {
        if (input[index] === ".") dots += 1;
        if (dots > 1) throw new Error("Invalid number");
        index += 1;
      }

      const text = input.slice(start, index);
      if (text === ".") throw new Error("Invalid number");
      rawTokens.push({ type: "number", value: Number(text) });
      continue;
    }

    if (/[a-z]/i.test(char)) {
      const start = index;
      while (index < input.length && /[a-z]/i.test(input[index])) index += 1;
      const word = input.slice(start, index).toLowerCase();

      if (word === "e") {
        rawTokens.push({ type: "constant", value: Math.E });
      } else if (FUNCTIONS.has(word)) {
        rawTokens.push({ type: "function", value: word });
      } else {
        throw new Error("Unknown token");
      }
      continue;
    }

    if (char === "π") {
      rawTokens.push({ type: "constant", value: Math.PI });
      index += 1;
      continue;
    }

    if (char === "√") {
      rawTokens.push({ type: "function", value: "sqrt" });
      index += 1;
      continue;
    }

    if ("+-*/^".includes(char)) {
      rawTokens.push({ type: "operator", value: char });
      index += 1;
      continue;
    }

    if (char === "!") {
      rawTokens.push({ type: "postfix", value: "!" });
      index += 1;
      continue;
    }

    if (char === "%") {
      rawTokens.push({ type: "postfix", value: "%" });
      index += 1;
      continue;
    }

    if (char === "(") {
      rawTokens.push({ type: "lparen", value: char });
      index += 1;
      continue;
    }

    if (char === ")") {
      rawTokens.push({ type: "rparen", value: char });
      index += 1;
      continue;
    }

    throw new Error("Unsupported character");
  }

  return addImplicitMultiplication(rawTokens);
}

function addImplicitMultiplication(tokens) {
  const result = [];

  tokens.forEach((token) => {
    const previous = result[result.length - 1];
    if (previous && needsImplicitMultiply(previous, token)) {
      result.push({ type: "operator", value: "*" });
    }
    result.push(token);
  });

  return result;
}

function needsImplicitMultiply(previous, current) {
  const previousEndsValue = ["number", "constant", "rparen", "postfix"].includes(previous.type);
  const currentStartsValue = ["number", "constant", "function", "lparen"].includes(current.type);
  return previousEndsValue && currentStartsValue;
}

class ExpressionParser {
  constructor(tokens, angleMode) {
    this.tokens = tokens;
    this.angleMode = angleMode;
    this.position = 0;
  }

  parse() {
    const value = this.parseAddition();
    if (!this.isDone()) throw new Error("Unexpected input");
    if (!Number.isFinite(value)) throw new Error("Invalid result");
    return normalizeZero(value);
  }

  parseAddition() {
    let value = this.parseMultiplication();

    while (this.matchOperator("+") || this.matchOperator("-")) {
      const operator = this.previous().value;
      const right = this.parseMultiplication();
      value = operator === "+" ? value + right : value - right;
    }

    return value;
  }

  parseMultiplication() {
    let value = this.parseUnary();

    while (this.matchOperator("*") || this.matchOperator("/")) {
      const operator = this.previous().value;
      const right = this.parseUnary();

      if (operator === "*") {
        value *= right;
      } else {
        if (right === 0) throw new Error("Division by zero");
        value /= right;
      }
    }

    return value;
  }

  parseUnary() {
    if (this.matchOperator("+")) return this.parseUnary();
    if (this.matchOperator("-")) return -this.parseUnary();
    return this.parsePower();
  }

  parsePower() {
    let value = this.parsePostfix();

    if (this.matchOperator("^")) {
      value = value ** this.parseUnary();
    }

    return value;
  }

  parsePostfix() {
    let value = this.parsePrimary();

    while (this.match("postfix")) {
      const operator = this.previous().value;
      value = operator === "!" ? factorial(value) : value / 100;
    }

    return value;
  }

  parsePrimary() {
    if (this.match("number") || this.match("constant")) {
      return this.previous().value;
    }

    if (this.match("function")) {
      const name = this.previous().value;
      this.consume("lparen", "Expected opening parenthesis");
      const value = this.parseAddition();
      this.consume("rparen", "Expected closing parenthesis");
      return FUNCTIONS.get(name)(value, this.angleMode);
    }

    if (this.match("lparen")) {
      const value = this.parseAddition();
      this.consume("rparen", "Expected closing parenthesis");
      return value;
    }

    throw new Error("Expected number");
  }

  match(type) {
    if (this.peek()?.type !== type) return false;
    this.position += 1;
    return true;
  }

  matchOperator(value) {
    const token = this.peek();
    if (token?.type !== "operator" || token.value !== value) return false;
    this.position += 1;
    return true;
  }

  consume(type, message) {
    if (this.match(type)) return this.previous();
    throw new Error(message);
  }

  peek() {
    return this.tokens[this.position];
  }

  previous() {
    return this.tokens[this.position - 1];
  }

  isDone() {
    return this.position >= this.tokens.length;
  }
}

function evaluateExpression(expression) {
  const tokens = scanExpression(expression);
  if (!tokens.length) return 0;
  return new ExpressionParser(tokens, state.angleMode).parse();
}

function factorial(value) {
  if (!Number.isInteger(value) || value < 0) throw new Error("Factorial domain error");
  if (value > 170) throw new Error("Result too large");

  let result = 1;
  for (let number = 2; number <= value; number += 1) {
    result *= number;
  }
  return result;
}

function normalizeZero(value) {
  return Math.abs(value) < 1e-12 ? 0 : value;
}

function formatNumber(value) {
  if (!Number.isFinite(value)) return "Error";
  const normalized = normalizeZero(value);
  const absolute = Math.abs(normalized);

  if (absolute !== 0 && (absolute >= 1e12 || absolute < 1e-8)) {
    return normalized.toExponential(8).replace(/\.?0+e/, "e");
  }

  return Number(normalized.toPrecision(12)).toString();
}

function renderExpression(expression) {
  return expression
    .replaceAll("*", "×")
    .replaceAll("/", "÷")
    .replaceAll("-", "−")
    .replaceAll("sqrt", "√");
}

function appendInput(value) {
  if (state.justCalculated) {
    state.expression = "";
    state.justCalculated = false;
  }

  if (value === ".") {
    appendDecimal();
    return;
  }

  if (value === ")") {
    if (!canCloseParenthesis()) return;
  }

  state.expression += value;
  updateView();
}

function appendConstant(value) {
  if (state.justCalculated) {
    state.expression = "";
    state.justCalculated = false;
  }
  state.expression += value;
  updateView();
}

function appendDecimal() {
  const numberMatch = state.expression.match(/(\d*\.\d*|\d+)$/);
  if (numberMatch?.[0].includes(".")) return;

  const last = lastChar();
  state.expression += !last || !/\d/.test(last) ? "0." : ".";
  updateView();
}

function appendOperator(operator) {
  if (state.justCalculated) {
    state.expression = state.result === "Error" ? "" : state.result;
    state.justCalculated = false;
  }

  const last = lastChar();

  if (!last) {
    if (operator === "-") {
      state.expression = "-";
      updateView();
    }
    return;
  }

  if (last === "(" && operator !== "-") return;

  if ("+*/^".includes(last)) {
    if (operator === "-") {
      state.expression += operator;
    } else {
      state.expression = state.expression.slice(0, -1) + operator;
    }
  } else if (last === "-") {
    const beforeLast = state.expression.at(-2);
    if (beforeLast && "+-*/^(".includes(beforeLast)) {
      state.expression = state.expression.slice(0, -1) + operator;
    } else {
      state.expression += operator;
    }
  } else {
    state.expression += operator;
  }

  updateView();
}

function appendPostfix(operator) {
  if (!state.expression || !canEndExpression()) return;
  if (state.justCalculated) state.justCalculated = false;
  state.expression += operator;
  updateView();
}

function appendFunction(value) {
  const functionName = value.slice(0, -1);
  const shouldWrapValue = ["inv", "square", "cube"].includes(functionName);

  if (state.justCalculated && state.result !== "Error") {
    state.expression = `${value}${state.result})`;
    state.justCalculated = false;
    updateView();
    return;
  }

  if (shouldWrapValue && state.expression && canEndExpression()) {
    state.expression = `${value}${state.expression})`;
  } else {
    if (state.justCalculated) state.expression = "";
    state.justCalculated = false;
    state.expression += value;
  }

  updateView();
}

function toggleSign() {
  if (state.justCalculated && state.result !== "Error") {
    state.expression = state.result;
    state.justCalculated = false;
  }

  if (!state.expression) {
    state.expression = "-";
  } else if (isWrappedNegative(state.expression)) {
    state.expression = state.expression.slice(2, -1);
  } else {
    state.expression = `-(${state.expression})`;
  }

  updateView();
}

function calculate() {
  if (!state.expression || !canEndExpression()) return;

  try {
    const value = evaluateExpression(state.expression);
    const result = formatNumber(value);
    state.result = result;
    state.justCalculated = true;
    pushHistory(state.expression, result);
  } catch {
    state.result = "Error";
    state.justCalculated = true;
  }

  updateView();
}

function backspace() {
  if (state.justCalculated) {
    state.expression = "";
    state.result = "0";
    state.justCalculated = false;
    updateView();
    return;
  }

  const suffix = ["square(", "cube(", "sin(", "cos(", "tan(", "log(", "abs(", "inv(", "ln(", "√("].find((item) =>
    state.expression.endsWith(item),
  );
  state.expression = suffix ? state.expression.slice(0, -suffix.length) : state.expression.slice(0, -1);
  updateView();
}

function clearAll() {
  state.expression = "";
  state.result = "0";
  state.justCalculated = false;
  updateView();
}

function memoryClear() {
  state.memory = 0;
  updateView();
}

function memoryRecall() {
  const recalled = formatNumber(state.memory);
  if (state.justCalculated) {
    state.expression = "";
    state.justCalculated = false;
  }
  state.expression += recalled;
  updateView();
}

function memoryAdd(multiplier = 1) {
  const value = currentNumericValue();
  if (value === null) return;
  state.memory += value * multiplier;
  updateView();
}

function currentNumericValue() {
  if (state.result !== "Error" && state.result !== "0") return Number(state.result);

  try {
    return evaluateExpression(state.expression);
  } catch {
    return null;
  }
}

function setAngleMode(angleMode) {
  state.angleMode = angleMode;
  document.querySelectorAll(".mode-button").forEach((button) => {
    button.classList.toggle("active", button.dataset.angle === angleMode);
  });
  updateView();
}

function pushHistory(expression, result) {
  state.history.unshift({ expression, result });
  state.history = state.history.slice(0, 12);
}

function renderHistory() {
  historyListEl.innerHTML = "";

  if (!state.history.length) {
    const empty = document.createElement("p");
    empty.className = "empty-history";
    empty.textContent = "No calculations yet.";
    historyListEl.append(empty);
    return;
  }

  state.history.forEach((entry) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    const expression = document.createElement("span");
    const result = document.createElement("span");

    button.type = "button";
    expression.className = "history-expression";
    result.className = "history-result";
    expression.textContent = renderExpression(entry.expression);
    result.textContent = entry.result;
    button.append(expression, result);
    button.addEventListener("click", () => {
      state.expression = entry.expression;
      state.result = entry.result;
      state.justCalculated = true;
      updateView();
    });

    item.append(button);
    historyListEl.append(item);
  });
}

function updateView() {
  expressionEl.textContent = state.expression ? renderExpression(state.expression) : "0";

  if (!state.justCalculated) {
    try {
      state.result = state.expression && canEndExpression() ? formatNumber(evaluateExpression(state.expression)) : "0";
    } catch {
      state.result = "0";
    }
  }

  resultEl.textContent = state.result;
  memoryIndicatorEl.classList.toggle("visible", state.memory !== 0);
  renderHistory();
  drawSignal(Number(state.result));
}

function canCloseParenthesis() {
  const openCount = [...state.expression].filter((char) => char === "(").length;
  const closeCount = [...state.expression].filter((char) => char === ")").length;
  const last = lastChar();
  return openCount > closeCount && last && !"+-*/^(".includes(last);
}

function canEndExpression() {
  const last = lastChar();
  return Boolean(last && !"+-*/^(".includes(last));
}

function lastChar() {
  return state.expression.at(-1) ?? "";
}

function isWrappedNegative(expression) {
  if (!expression.startsWith("-(") || !expression.endsWith(")")) return false;

  let depth = 0;
  for (let index = 1; index < expression.length; index += 1) {
    const char = expression[index];
    if (char === "(") depth += 1;
    if (char === ")") depth -= 1;
    if (depth === 0 && index < expression.length - 1) return false;
  }

  return true;
}

function drawSignal(rawValue) {
  const context = signalCanvas.getContext("2d");
  const rect = signalCanvas.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  const width = Math.max(1, Math.floor(rect.width * scale));
  const height = Math.max(1, Math.floor(rect.height * scale));
  const value = Number.isFinite(rawValue) ? rawValue : 0;

  if (signalCanvas.width !== width || signalCanvas.height !== height) {
    signalCanvas.width = width;
    signalCanvas.height = height;
  }

  context.clearRect(0, 0, width, height);
  context.fillStyle = "#1d2723";
  context.fillRect(0, 0, width, height);

  context.strokeStyle = "rgba(248, 244, 235, 0.1)";
  context.lineWidth = 1 * scale;
  for (let x = 0; x <= width; x += 32 * scale) {
    context.beginPath();
    context.moveTo(x, 0);
    context.lineTo(x, height);
    context.stroke();
  }
  for (let y = 0; y <= height; y += 28 * scale) {
    context.beginPath();
    context.moveTo(0, y);
    context.lineTo(width, y);
    context.stroke();
  }

  const centerY = height / 2;
  const amplitude = height * (0.18 + Math.abs(Math.sin(value || 1)) * 0.18);
  const phase = value / 4;

  drawWave(context, width, centerY, amplitude, phase, "#20b8a4", scale);
  drawWave(context, width, centerY, amplitude * 0.58, phase + Math.PI / 3, "#f0a33a", scale);

  context.fillStyle = "rgba(248, 244, 235, 0.78)";
  context.font = `${12 * scale}px ui-sans-serif, system-ui, sans-serif`;
  context.fillText(state.angleMode, 14 * scale, 24 * scale);
}

function drawWave(context, width, centerY, amplitude, phase, color, scale) {
  context.beginPath();
  context.strokeStyle = color;
  context.lineWidth = 3 * scale;

  for (let x = 0; x <= width; x += 3 * scale) {
    const progress = x / width;
    const y = centerY + Math.sin(progress * Math.PI * 4 + phase) * amplitude;
    if (x === 0) {
      context.moveTo(x, y);
    } else {
      context.lineTo(x, y);
    }
  }

  context.stroke();
}

calculatorEl.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (!button) return;

  const { action, value } = button.dataset;

  if (button.dataset.angle) {
    setAngleMode(button.dataset.angle);
    return;
  }

  switch (action) {
    case "input":
      appendInput(value);
      break;
    case "constant":
      appendConstant(value);
      break;
    case "operator":
      appendOperator(value);
      break;
    case "postfix":
      appendPostfix(value);
      break;
    case "function":
      appendFunction(value);
      break;
    case "toggle-sign":
      toggleSign();
      break;
    case "calculate":
      calculate();
      break;
    case "backspace":
      backspace();
      break;
    case "clear":
      clearAll();
      break;
    case "memory-clear":
      memoryClear();
      break;
    case "memory-recall":
      memoryRecall();
      break;
    case "memory-add":
      memoryAdd(1);
      break;
    case "memory-subtract":
      memoryAdd(-1);
      break;
    case "clear-history":
      state.history = [];
      updateView();
      break;
    default:
      break;
  }
});

document.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.metaKey || event.altKey) return;

  const key = event.key;
  if (/^\d$/.test(key) || key === "." || key === "(" || key === ")") {
    event.preventDefault();
    appendInput(key);
  } else if (["+", "-", "*", "/", "^"].includes(key)) {
    event.preventDefault();
    appendOperator(key);
  } else if (key === "Enter" || key === "=") {
    event.preventDefault();
    calculate();
  } else if (key === "Backspace") {
    event.preventDefault();
    backspace();
  } else if (key === "Escape") {
    event.preventDefault();
    clearAll();
  } else if (key === "!") {
    event.preventDefault();
    appendPostfix("!");
  } else if (key === "%") {
    event.preventDefault();
    appendPostfix("%");
  } else if (key.toLowerCase() === "p") {
    event.preventDefault();
    appendConstant("π");
  } else if (key.toLowerCase() === "e") {
    event.preventDefault();
    appendConstant("e");
  }
});

window.addEventListener("resize", () => drawSignal(Number(state.result)));

updateView();
