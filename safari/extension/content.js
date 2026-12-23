"use strict";
(() => {
  // src/core/chatFallback.ts
  var FALLBACK_MODEL = "gpt-6.2-sol";
  var ChatQuotaError = class extends Error {
  };
  function replayChat(context, history, message) {
    return [context, ...history, { role: "user", content: message }];
  }
  var ChatFallback = class {
    constructor() {
      this.usingApi = false;
    }
    async send(args) {
      let partial = false;
      const onText = (delta) => {
        if (!delta || !args.current()) return;
        partial = true;
        args.onText(delta);
      };
      if (!args.current()) throw new Error("\u4F1A\u8A71\u304C\u5207\u308A\u66FF\u308F\u308A\u307E\u3057\u305F");
      if (this.usingApi) {
        const key = args.readKey();
        if (!key) throw new Error("\u3053\u306E\u4F1A\u8A71\u306B\u4F7F\u3046OpenAI API\u30AD\u30FC\u304C\u3042\u308A\u307E\u305B\u3093");
        return args.api(key, FALLBACK_MODEL, onText);
      }
      try {
        return await args.primary(onText);
      } catch (error) {
        if (!(error instanceof ChatQuotaError) || partial || !args.current()) throw error;
        const key = args.readKey();
        if (!key) throw error;
        this.usingApi = true;
        args.switched();
        return args.api(key, FALLBACK_MODEL, onText);
      }
    }
  };

  // src/core/qbDom.ts
  var SELECTORS = {
    container: ".question-container",
    questionId: ".question-wrapper .header[qb='true'] span:first-child, .question-wrapper .header span:first-child",
    progress: ".question-nav__number",
    options: ".multiple-answer-options li, .single-answer-options li",
    footerRef: ".question-footer span",
    tagFirst: ".custom-icon-icon_first",
    tagCompulsory: ".custom-icon-icon_compulsory",
    navArea: ".question-nav",
    navPrevIcon: ".custom-icon-arrow_left",
    navNextIcon: ".custom-icon-arrow_right",
    answerSection: "#answerSection",
    answerRevealButton: "#answerSection .btn"
  };
  var SUPPORT_UI = '[id^="qb-support-"], [id^="uw-support-"], [data-qb-support-root], [data-uw-support], [data-uw-support-qb-sources], [data-uw-support-qb-soumatome], .uw-support-note-reference-inline';
  var QUESTION_ID_PATTERN = /\b\d{3}[A-Z]\d{1,3}\b/;
  var OPTION_LABEL_PATTERN = /^[a-g]$/;
  var FULLWIDTH_OPTION_LABEL_PATTERN = /^[ａ-ｇ]$/;
  var NEXT_KEYWORDS = ["\u6B21\u3078", "\u6B21\u306E\u554F\u984C", "\u6B21", "Next"];
  var PREV_KEYWORDS = ["\u524D\u3078", "\u524D\u306E\u554F\u984C", "\u524D", "Prev", "Previous"];
  var SUBMIT_KEYWORDS = [
    "\u89E3\u7B54\u3059\u308B",
    "\u56DE\u7B54\u3092\u9001\u4FE1",
    "\u89E3\u7B54\u3092\u9001\u4FE1",
    "\u56DE\u7B54\u3092\u63D0\u51FA",
    "\u89E3\u7B54\u3092\u63D0\u51FA",
    "\u9001\u4FE1\u3059\u308B",
    "\u63D0\u51FA\u3059\u308B",
    "\u5224\u5B9A\u3059\u308B",
    "\u63A1\u70B9\u3059\u308B"
  ];
  var REVEAL_KEYWORDS = ["\u89E3\u7B54\u3092\u78BA\u8A8D\u3059\u308B", "\u89E3\u7B54\u3092\u78BA\u8A8D", "\u89E3\u7B54\u3092\u898B\u308B", "\u89E3\u8AAC\u3092\u898B\u308B"];
  function extractQuestionInfo(doc, url) {
    const container = getQuestionContainer(doc);
    if (!container) return null;
    const idFromDom = textFrom(container.querySelector(SELECTORS.questionId)) || findQuestionIdFromText(container) || findQuestionIdFromText(doc.body);
    const idFromUrl = questionIdFromUrl(url);
    const progressText = normalizeSpace(textFrom(container.querySelector(SELECTORS.progress))) || findTextMatching(container, /演習\s*\d+\s*\/\s*\d+\s*問目/);
    const pageRef = textFrom(container.querySelector(SELECTORS.footerRef)) || findTextMatching(container, /\[?\s*掲載頁[：:][^\]\n]+]?/);
    const oldOptionCount = countElements(container, SELECTORS.options);
    const newOptionCount = getNewUiOptionElements(doc).length;
    const optionCount = oldOptionCount ?? (newOptionCount > 0 ? newOptionCount : null);
    const tags = [];
    if (container.querySelector(SELECTORS.tagFirst)) tags.push("first");
    if (container.querySelector(SELECTORS.tagCompulsory)) tags.push("compulsory");
    const imageAlts = Array.from(container.querySelectorAll("img[alt]")).filter((img) => !isSupportElement(img)).map((img) => img.alt.trim()).filter(Boolean);
    for (const alt of imageAlts) {
      if (!tags.includes(alt)) tags.push(alt);
    }
    return {
      id: idFromDom || idFromUrl,
      progressText: progressText || null,
      pageRef: pageRef || null,
      optionCount: optionCount ?? null,
      tags,
      updatedAt: Date.now()
    };
  }
  function extractQuestionSnapshot(doc, url) {
    const container = getQuestionContainer(doc);
    if (!container) return null;
    const info = extractQuestionInfo(doc, url);
    const questionText = extractQuestionText(container);
    const imageUrls = extractQuestionImageUrls(container, url);
    const optionTexts = extractOptionTexts(container);
    return {
      id: info?.id ?? questionIdFromUrl(url),
      url,
      questionText,
      imageUrls,
      optionTexts,
      progressText: info?.progressText ?? null,
      pageRef: info?.pageRef ?? null,
      tags: info?.tags ?? [],
      updatedAt: Date.now()
    };
  }
  function isQuestionDocument(doc, url) {
    if (getQuestionContainer(doc)) return true;
    if (questionIdFromUrl(url) && getSubmitButton(doc)) return true;
    if (getNavigationTarget(doc, "prev") || getNavigationTarget(doc, "next")) return true;
    return false;
  }
  function getNavigationTarget(doc, direction) {
    const iconSelector = direction === "next" ? SELECTORS.navNextIcon : SELECTORS.navPrevIcon;
    const answerRoot = doc.querySelector(SELECTORS.answerSection) ?? doc;
    const answerIcon = findIconWithin(answerRoot, iconSelector);
    if (answerIcon) return answerIcon;
    const iconTargets = findClickTargetByIcon(doc, iconSelector);
    if (iconTargets) return iconTargets;
    const navRoots = [doc.querySelector(SELECTORS.navArea)];
    const keywords = direction === "next" ? NEXT_KEYWORDS : PREV_KEYWORDS;
    for (const root2 of navRoots) {
      const candidates = collectCandidates(root2 ?? void 0).filter(
        (el) => !matchesKeywords(el, REVEAL_KEYWORDS)
      );
      const target = findFirstMatching(candidates, keywords);
      if (target) return target;
    }
    const pageKeywords = direction === "next" ? ["\u6B21\u306E\u554F\u984C", "\u6B21\u3078", "\u5B8C\u4E86\uFF08\u6F14\u7FD2\u7D50\u679C\uFF09"] : ["\u524D\u306E\u554F\u984C", "\u524D\u3078"];
    const pageCandidates = collectCandidates(doc.body).filter(
      (el) => !matchesKeywords(el, REVEAL_KEYWORDS)
    );
    const pageTarget = findFirstMatching(pageCandidates, pageKeywords);
    if (pageTarget) return pageTarget;
    const newUiTarget = findNewUiNavigationTarget(doc, direction);
    if (newUiTarget) return newUiTarget;
    return null;
  }
  function getOptionElements(doc) {
    const oldOptions = Array.from(doc.querySelectorAll(SELECTORS.options));
    if (oldOptions.length > 0) return oldOptions;
    return getNewUiOptionElements(doc);
  }
  function getClickableOptionElement(option) {
    const input = option.querySelector("input");
    if (input instanceof HTMLElement && isEnabled(input)) return input;
    const label2 = option.querySelector("label");
    if (label2 instanceof HTMLElement && isEnabled(label2)) return label2;
    const button = option.querySelector("button");
    if (button instanceof HTMLElement && isEnabled(button)) return button;
    const div = option.querySelector(".ans");
    if (div instanceof HTMLElement && isEnabled(div)) return div;
    return findClickableAncestor(option) ?? (isEnabled(option) ? option : null);
  }
  function getSubmitButton(doc) {
    const container = getQuestionContainer(doc);
    const candidates = collectCandidates(container ?? doc.body);
    return findFirstMatching(candidates, SUBMIT_KEYWORDS);
  }
  function getAnswerRevealButton(doc) {
    const button = doc.querySelector(SELECTORS.answerRevealButton);
    if (button instanceof HTMLElement && matchesKeywords(button, REVEAL_KEYWORDS)) {
      return findClickableAncestor(button) ?? button;
    }
    const answerArea = doc.querySelector(SELECTORS.answerSection);
    const candidates = collectCandidates(answerArea ?? doc.body);
    const matched = findFirstMatching(candidates, REVEAL_KEYWORDS);
    return matched ? findClickableAncestor(matched) ?? matched : null;
  }
  function questionIdFromUrl(url) {
    try {
      const parsed = new URL(url);
      const pathMatch = parsed.pathname.match(/\/Answer\/([^/]+)/i);
      if (pathMatch && pathMatch[1]) return pathMatch[1];
      const queryId = parsed.searchParams.get("question_id");
      if (queryId) return queryId;
      if (parsed.hash.includes("/Answer/")) {
        const hashMatch = parsed.hash.match(/\/Answer\/([^/]+)/i);
        if (hashMatch && hashMatch[1]) return hashMatch[1];
      }
    } catch {
      return null;
    }
    return null;
  }
  function textFrom(element) {
    return element?.textContent?.trim() ?? "";
  }
  function normalizeSpace(value) {
    return value.replace(/\s+/g, " ").trim();
  }
  function countElements(root2, selector) {
    const list = root2.querySelectorAll(selector);
    return list.length > 0 ? list.length : null;
  }
  function getQuestionContainer(doc) {
    const oldContainer = doc.querySelector(SELECTORS.container);
    if (oldContainer) return oldContainer;
    const idElement = findQuestionIdElement(doc);
    if (idElement) {
      return idElement.closest("main") ?? idElement.closest(".rounded-lg") ?? idElement.parentElement;
    }
    const submitButton = findFirstMatching(collectCandidates(doc.body), SUBMIT_KEYWORDS);
    if (submitButton) return submitButton.closest("main") ?? submitButton.parentElement;
    return null;
  }
  function findQuestionIdElement(root2) {
    const elements = Array.from(root2.querySelectorAll("span, div, h1, h2, h3"));
    return elements.find((element) => {
      if (isSupportElement(element)) return false;
      return Array.from(element.childNodes).some(
        (node) => node.nodeType === 3 && QUESTION_ID_PATTERN.test(normalizeSpace(node.textContent ?? ""))
      );
    }) ?? null;
  }
  function findQuestionIdFromText(root2) {
    if (!root2) return null;
    const doc = root2 instanceof Document ? root2 : root2.ownerDocument;
    if (!doc) return null;
    const walker = doc.createTreeWalker(root2, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      if (parent && !isSupportElement(parent)) {
        const match = normalizeSpace(node.textContent ?? "").match(QUESTION_ID_PATTERN);
        if (match) return match[0];
      }
      node = walker.nextNode();
    }
    return null;
  }
  function findTextMatching(root2, pattern) {
    if (!root2) return null;
    const doc = root2 instanceof Document ? root2 : root2.ownerDocument;
    if (!doc) return null;
    const walker = doc.createTreeWalker(root2, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const parent = node.parentElement;
      if (parent && !isSupportElement(parent)) {
        const text = normalizeSpace(node.textContent ?? "");
        const match = text.match(pattern);
        if (match) return match[0];
      }
      node = walker.nextNode();
    }
    return null;
  }
  function getNewUiOptionElements(doc) {
    return Array.from(doc.querySelectorAll("button")).filter(isNewUiOptionButton);
  }
  function isNewUiOptionButton(button) {
    if (!isEnabled(button) || isSupportElement(button)) return false;
    if (!button.querySelector(".html_renderer")) return false;
    const labels = Array.from(button.querySelectorAll("span")).filter(
      (element) => !element.closest(".html_renderer")
    );
    return labels.some((element) => {
      const label2 = normalizeSpace(element.textContent ?? "").toLowerCase();
      return OPTION_LABEL_PATTERN.test(label2) || FULLWIDTH_OPTION_LABEL_PATTERN.test(label2);
    });
  }
  function findNewUiNavigationTarget(doc, direction) {
    const buttons = Array.from(doc.querySelectorAll("button")).filter(
      (button) => isEnabled(button) && !isSupportElement(button)
    );
    const matches = buttons.filter((button) => {
      const pathData = Array.from(button.querySelectorAll("path")).map((path) => path.getAttribute("d") ?? "").join(" ");
      return direction === "next" ? pathData.includes("M10 6L8.59") : pathData.includes("M15.41 7.41");
    });
    const fixedNavigationButton = matches.find(
      (button) => button.className.toString().split(/\s+/).includes("h-32")
    );
    if (fixedNavigationButton) return fixedNavigationButton;
    return matches.sort(
      (a, b) => normalizeSpace(a.textContent ?? "").length - normalizeSpace(b.textContent ?? "").length
    )[0] ?? null;
  }
  function textWithout(root2, excluded) {
    const walker = root2.ownerDocument.createTreeWalker(root2, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node2) {
        if (node2.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
        return node2.matches(excluded) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP;
      }
    });
    const chunks = [];
    let node;
    while (node = walker.nextNode()) chunks.push(node.nodeValue ?? "");
    return normalizeSpace(chunks.join(""));
  }
  function extractQuestionText(container) {
    const excluded = [
      SUPPORT_UI,
      SELECTORS.options,
      SELECTORS.answerSection,
      SELECTORS.navArea,
      ".question-footer",
      ".widget-search",
      ".widget-note",
      ".contents__right"
    ].join(", ");
    return textWithout(container, excluded).slice(0, 2400) || null;
  }
  function extractOptionTexts(container) {
    const doc = container.ownerDocument;
    const legacyOptions = Array.from(container.querySelectorAll(SELECTORS.options));
    const options2 = legacyOptions.length > 0 ? legacyOptions : getNewUiOptionElements(doc);
    const results = [];
    for (const option of options2) {
      const text = option.querySelector(SUPPORT_UI) ? textWithout(option, SUPPORT_UI) : normalizeSpace(option.textContent ?? "");
      if (!text) continue;
      if (!results.includes(text)) results.push(text);
    }
    return results.slice(0, 8);
  }
  function extractQuestionImageUrls(container, url) {
    const images = Array.from(container.querySelectorAll("img"));
    const results = [];
    for (const image of images) {
      if (isSupportElement(image)) continue;
      const src = image.getAttribute("src") ?? "";
      if (!src) continue;
      if (image.closest(SELECTORS.options)) continue;
      if (image.closest(".question-footer")) continue;
      if (image.closest(".question-nav")) continue;
      if (image.closest(".widget-search")) continue;
      if (image.closest(".widget-note")) continue;
      if (image.closest(".contents__right")) continue;
      if (src.includes("no_image")) continue;
      let resolved;
      try {
        resolved = new URL(src, url).toString();
      } catch {
        continue;
      }
      if (!results.includes(resolved)) results.push(resolved);
    }
    return results.slice(0, 4);
  }
  function collectCandidates(root2) {
    if (!root2) return [];
    const elements = root2.querySelectorAll("a, button, [role='button'], .btn");
    return Array.from(elements).filter((el) => isEnabled(el) && !isSupportElement(el));
  }
  function findFirstMatching(elements, keywords) {
    for (const keyword of keywords) {
      const target = elements.find((el) => matchesKeyword(el, keyword));
      if (target) return target;
    }
    return null;
  }
  function matchesKeywords(element, keywords) {
    return keywords.some((keyword) => matchesKeyword(element, keyword));
  }
  function matchesKeyword(element, keyword) {
    const text = normalizeSpace(element.textContent ?? "");
    const aria = normalizeSpace(element.getAttribute("aria-label") ?? "");
    const title = normalizeSpace(element.getAttribute("title") ?? "");
    return text.includes(keyword) || aria.includes(keyword) || title.includes(keyword);
  }
  function findClickTargetByIcon(doc, selector) {
    const icons = Array.from(doc.querySelectorAll(selector));
    for (const icon of icons) {
      const target = findClickableAncestor(icon);
      if (target) return target;
    }
    return null;
  }
  function findIconWithin(root2, selector) {
    const icon = root2.querySelector(selector);
    if (!icon) return null;
    return icon;
  }
  function findClickableAncestor(element) {
    const target = element.closest("a, button, [role='button'], .btn");
    if (target && isEnabled(target)) return target;
    const parent = element.parentElement;
    return parent && isEnabled(parent) ? parent : null;
  }
  function isEnabled(element) {
    const ariaDisabled = element.getAttribute("aria-disabled");
    if (ariaDisabled === "true") return false;
    if ("disabled" in element && element.disabled) return false;
    return true;
  }
  function isSupportElement(element) {
    return Boolean(element.closest(SUPPORT_UI));
  }

  // src/core/settings.ts
  var MODIFIER_LABELS = ["Ctrl", "Alt", "Shift", "Meta"];
  var CHAT_MODEL_OPTIONS = [
    "gpt-5-mini",
    "gpt-5.2",
    "gpt-5.2-chat-latest",
    "gpt-5",
    "gpt-4.1",
    "gpt-4o"
  ];
  var DEFAULT_OPTION_KEYS = ["A", "B", "C", "D", "E", "F", "G"];
  var LEGACY_OPTION_KEYS = DEFAULT_OPTION_KEYS.slice(0, 5);
  var CHAT_TEMPLATE_LIMIT = 5;
  var DEFAULT_EXPLANATION_PROMPTS = {
    highschool: "\u9AD8\u6821\u751F\u3067\u3082\u308F\u304B\u308B\u3088\u3046\u306B\u3001\u5C02\u9580\u7528\u8A9E\u306F\u3067\u304D\u308B\u3060\u3051\u907F\u3051\u3001\u5FC5\u8981\u306A\u3089\u7C21\u5358\u306A\u8A00\u3044\u63DB\u3048\u3068\u77ED\u3044\u4F8B\u3048\u3092\u6DFB\u3048\u3066\u8AAC\u660E\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
    "med-junior": "\u533B\u5B66\u90E8\u4F4E\u5B66\u5E74\u5411\u3051\u306B\u3001\u57FA\u672C\u7684\u306A\u5C02\u9580\u7528\u8A9E\u306F\u4F7F\u3063\u3066\u3088\u3044\u306E\u3067\u3001\u91CD\u8981\u30DD\u30A4\u30F3\u30C8\u3092\u7C21\u6F54\u306B\u6574\u7406\u3057\u3066\u8AAC\u660E\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
    "med-senior": "\u533B\u5B66\u90E8\u9AD8\u5B66\u5E74\u301C\u7814\u4FEE\u533B\u30EC\u30D9\u30EB\u3067\u3001\u75C5\u614B\u751F\u7406\u3084\u9451\u5225\u30DD\u30A4\u30F3\u30C8\u306B\u8E0F\u307F\u8FBC\u307F\u3001\u7C21\u6F54\u3060\u304C\u5BC6\u5EA6\u306E\u9AD8\u3044\u8AAC\u660E\u306B\u3057\u3066\u304F\u3060\u3055\u3044\u3002"
  };
  var DEFAULT_CHAT_TEMPLATES = [
    {
      enabled: true,
      label: "\u30D2\u30F3\u30C8",
      shortcut: "Ctrl+Z",
      prompt: "\u7D76\u5999\u306A\u30D2\u30F3\u30C8\uFF08\u7B54\u3048\u3042\u308A\u304D\u3067\u306A\u304F\u3001\u6240\u898B\u3084\u75C7\u72B6\u304B\u3089\u63A8\u8AD6\u3059\u308B\u8996\u70B9\u3067\u601D\u8003\u529B\u3092\u990A\u3046\u7B54\u3048\u306B\u8FEB\u308A\u3059\u304E\u306A\u3044\u3082\u306E\uFF09\u3092\u3069\u3046\u305E\u3002\u203B400\u6587\u5B57\u4EE5\u5185\u3067\u56DE\u7B54\u3057\u3066\u304F\u3060\u3055\u3044\u3002"
    },
    {
      enabled: true,
      label: "4\u7B87\u6761",
      shortcut: "Ctrl+4",
      prompt: [
        "\u5404\u3005\u306E\u9078\u629E\u80A2\u306B\u3064\u3044\u3066\u3001\u4EE5\u4E0B\u306E4\u7B87\u6761\u3092\u5B88\u3063\u3066\u308F\u304B\u308A\u3084\u3059\u304F\u89E3\u8AAC\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
        "",
        "\u2776 \u4E00\u8A00\u3067\u3044\u3046\u3068\uFF1F\uFF08\u76F4\u611F\u7684\u306A\u30A4\u30E1\u30FC\u30B8\uFF09",
        "",
        "\u305D\u306E\u75C5\u614B\u30FB\u75C7\u72B6\u30FB\u6240\u898B\u306B\u3064\u3044\u3066\u3001\u521D\u3081\u3066\u805E\u3044\u305F\u4EBA\u3067\u3082\u76F4\u611F\u7684\u306B\u7406\u89E3\u3067\u304D\u308B\u3088\u3046\u306A\u3001\u5177\u4F53\u7684\u306A\u30A4\u30E1\u30FC\u30B8\u3084\u6BD4\u55A9\u3092\u4E00\u6587\u3067\u8868\u73FE\u3059\u308B\uFF08\u57FA\u672C\u7684\u306B\u4F53\u8A00\u6B62\u3081\uFF09\u3002\u5C02\u9580\u7528\u8A9E\u3084\u53B3\u5BC6\u306A\u5B9A\u7FA9\u3067\u306F\u306A\u304F\u3001\u300C\u306A\u308B\u307B\u3069\u3001\u305D\u3046\u3044\u3046\u611F\u3058\u304B\u300D\u3068\u30A4\u30E1\u30FC\u30B8\u304C\u6E67\u304F\u8868\u73FE\u3092\u5FC3\u304C\u3051\u308B\u3002",
        "",
        "\u4F8B\uFF08\u88C2\u809B\u306E\u5834\u5408\uFF09\uFF1A",
        "\u2705 \u300C\u786C\u3044\u4FBF\u3067\u809B\u9580\u304C\u201C\u7D19\u306E\u3088\u3046\u306B\u30D4\u30EA\u30C3\u3068\u88C2\u3051\u308B\u201D\u300D",
        "\u274C \u300C\u88C2\u809B\u306E\u591A\u304F\u306F\u5F8C\u65B9\u6B63\u4E2D\u306B\u3067\u304D\u308B\u300D\uFF08\u5177\u4F53\u6027\u3084\u30A4\u30E1\u30FC\u30B8\u304C\u4E0D\u8DB3\uFF09",
        "",
        "\u2777 \u56E0\u679C\u95A2\u4FC2\u30B9\u30BF\u30A4\u30EB\uFF08Pathophysiology\u306E\u9023\u9396\uFF09",
        "",
        "\u8A3A\u65AD\u306B\u81F3\u308B\u601D\u8003\u30D7\u30ED\u30BB\u30B9\u3067\u306F\u306A\u304F\u3001\u75C5\u614B\u305D\u306E\u3082\u306E\u304C\u4F53\u5185\u3067\u5F15\u304D\u8D77\u3053\u3059\u73FE\u8C61\u306E\u9023\u9396\u3092\u6642\u7CFB\u5217\u30FB\u56E0\u679C\u95A2\u4FC2\u9806\u306B\u793A\u3059\u3002\u30AD\u30FC\u30EF\u30FC\u30C9\u3092\u300C\u2193\u2192\u300D\u3067\u7D50\u3073\u3001\u751F\u4F53\u5185\u3067\u5B9F\u969B\u306B\u8D77\u304D\u3066\u3044\u308B\u5185\u5BB9\u30FB\u75C7\u72B6\u30FB\u6240\u898B\u3092\u9806\u5E8F\u7ACB\u3066\u3066\u8868\u73FE\u3059\u308B\u3002",
        "",
        "\u4F8B\uFF08ASO\u767A\u75C7\u6A5F\u5E8F\uFF09\uFF1A",
        "\u7CD6\u5C3F\u75C5\u30FB\u9AD8\u8840\u5727\u30FB\u9AD8\u8102\u8840\u75C7\u30FB\u55AB\u7159\u306A\u3069\u306E\u52D5\u8108\u786C\u5316\u30EA\u30B9\u30AF\u2191",
        "\u2193",
        "\u4E2D\u301C\u5927\u52D5\u8108\uFF08\u4E3B\u306B\u4E0B\u80A2\u52D5\u8108\uFF09\u3067\u52D5\u8108\u786C\u5316\u6027\u30D7\u30E9\u30FC\u30AF\u5F62\u6210\uFF08\u8102\u8CEA\u6838\uFF0B\u7DDA\u7DAD\u6027\u88AB\u819C\uFF09",
        "\u2193",
        "\u7BA1\u8154\u72ED\u7A84 \u2192 \u5B89\u9759\u6642\u306F\u8840\u6D41\u4FDD\u305F\u308C\u308B\u304C\u3001\u904B\u52D5\u6642\u306F\u9700\u8981\uFF1E\u4F9B\u7D66\u306B",
        "\u2193",
        "\u4E0B\u80A2\u306E\u9593\u6B20\u6027\u8DDB\u884C\uFF08claudication\uFF09\u3001\u3055\u3089\u306B\u306F\u5B89\u9759\u6642\u75DB\u3078\u3068\u9032\u884C",
        "\u2193",
        "\u8840\u6D41\u4E0D\u8DB3\u304C\u9AD8\u5EA6\u5316 \u2192 \u672B\u68A2\u6F70\u760D\uFF08\u8DB3\u8DBE\u5148\u7AEF\u306A\u3069\uFF09\u30FB\u76AE\u819A\u840E\u7E2E\u30FB\u58CA\u75BD",
        "\u2193",
        "\u591C\u9593\u3084\u8DB3\u6319\u4E0A\u6642\u306B\u8840\u6D41\u304C\u3055\u3089\u306B\u4F4E\u4E0B \u2192 \u5B89\u9759\u6642\u75DB\u304C\u60AA\u5316 \u2192 \u8DB3\u3092\u5782\u3089\u3057\u3066\u5BDD\u308B\u3068\u697D\u306B\u306A\u308B",
        "",
        "\u2778 \u60C5\u5831\u3092\u843D\u3068\u3055\u306A\u3044",
        "",
        "\u554F\u984C\u6587\u306B\u8A18\u8F09\u3055\u308C\u3066\u3044\u308B\u81E8\u5E8A\u60C5\u5831\uFF08\u75C7\u72B6\u3001\u6240\u898B\u3001\u8A98\u56E0\u3001\u80CC\u666F\u306A\u3069\uFF09\u306F\u5FC5\u305A\u56E0\u679C\u95A2\u4FC2\u30B9\u30BF\u30A4\u30EB\u5185\u306B\u9069\u5207\u306B\u7D44\u307F\u8FBC\u3080\u3002\u8FFD\u52A0\u306E\u88DC\u8DB3\u60C5\u5831\u3092\u5165\u308C\u308B\u3053\u3068\u306F\u53EF\u80FD\u3060\u304C\u3001\u5143\u306E\u554F\u984C\u6587\u306E\u60C5\u5831\u3092\u524A\u9664\u3057\u306A\u3044\u3088\u3046\u6CE8\u610F\u3059\u308B\u3002",
        "",
        "\u2779 \u6B63\u89E3\u9078\u629E\u80A2\u3092\u3048\u3053\u3072\u3044\u304D\u3057\u306A\u3044",
        "",
        "\u3059\u3079\u3066\u306E\u9078\u629E\u80A2\u306B\u5BFE\u3057\u3066\u3001\u540C\u3058\u30EC\u30D9\u30EB\u306E\u8A73\u7D30\u3055\u3068\u660E\u78BA\u3055\u3067\u89E3\u8AAC\u3092\u884C\u3046\u3002\u305F\u3060\u3057\u3001\u554F\u984C\u6587\u306E\u6240\u898B\u3084\u75C7\u72B6\u304C\u660E\u3089\u304B\u306B\u6B63\u89E3\u9078\u629E\u80A2\u306E\u75C5\u614B\u306B\u95A2\u9023\u3059\u308B\u5834\u5408\u3001\u305D\u308C\u3089\u306F\u6B63\u89E3\u9078\u629E\u80A2\u306E\u56E0\u679C\u95A2\u4FC2\u30B9\u30BF\u30A4\u30EB\u306B\u660E\u793A\u7684\u306B\u7D44\u307F\u8FBC\u3080\u3002",
        "",
        "\u2E3B",
        "",
        "\u4EE5\u4E0B\u306F\u6539\u5584\u5F8C\u306E\u5177\u4F53\u4F8B\u3067\u3059\u3002",
        "",
        "\u2705 \u6B63\u89E3\uFF1AF. Posterior midline of the anal verge",
        "",
        "\u2776 \u4E00\u8A00\u3067\u3044\u3046\u3068\uFF1F",
        "",
        "\u786C\u3044\u4FBF\u304C\u300C\u7D19\u3092\u7834\u308B\u3088\u3046\u306B\u300D\u809B\u9580\u306E\u5F8C\u308D\u5074\u3092\u88C2\u3044\u3066\u3057\u307E\u3046",
        "",
        "\u2777 \u56E0\u679C\u95A2\u4FC2\u30B9\u30BF\u30A4\u30EB",
        "",
        "\u6162\u6027\u4FBF\u79D8\u30FB\u786C\u4FBF",
        "\u2193",
        "\u809B\u9580\u90E8\u3078\u306E\u904E\u5EA6\u306A\u5F35\u529B\u3068\u4F38\u5C55",
        "\u2193",
        "\u809B\u9580\u7C98\u819C\u304C\u88C2\u3051\u308B\uFF08\u7279\u306B\u5F8C\u65B9\u6B63\u4E2D\u306F\u8840\u6D41\u304C\u5C11\u306A\u304F\u5F31\u3044\uFF09",
        "\u2193",
        "\u88C2\u809B\u5F62\u6210",
        "\uFF0B",
        "\u809B\u9580\u62EC\u7D04\u7B4B\u306E\u3051\u3044\u308C\u3093 \u2192 \u88C2\u5275\u306E\u6CBB\u7652\u304C\u9045\u308C\u3001\u5F37\u3044\u75DB\u307F",
        "",
        "\u2778 \u60C5\u5831\u3092\u843D\u3068\u3055\u306A\u3044",
        "\u2022 \u88C2\u809B\u306F\u6B6F\u72B6\u7DDA\u3088\u308A\u9060\u4F4D\uFF08\u76AE\u819A\u5BC4\u308A\uFF09\u306E\u7E26\u65B9\u5411\u306E\u88C2\u5275",
        "\u2022 \u786C\u4FBF\u306E\u901A\u904E\u3001\u6162\u6027\u4FBF\u79D8\u3001\u904E\u5EA6\u306E\u4F38\u5C55\u304C\u8A98\u56E0\u3068\u306A\u308B",
        "\u2022 \u5F8C\u65B9\u6B63\u4E2D\u304C\u8840\u6D41\u4E0D\u8DB3\u306E\u305F\u3081\u6700\u3082\u8D77\u3053\u308A\u3084\u3059\u3044",
        "\u2022 \u9BAE\u8840\u4FBF\uFF08\u30C8\u30A4\u30EC\u30C3\u30C8\u30DA\u30FC\u30D1\u30FC\u306B\u4ED8\u7740\uFF09\u3068\u6392\u4FBF\u6642\u306E\u92ED\u3044\u75DB\u307F\u304C\u5178\u578B\u7684\u306A\u75C7\u72B6",
        "",
        "\uFF08\u4ED6\u306E\u9078\u629E\u80A2\u306B\u3064\u3044\u3066\u3082\u540C\u69D8\u306E\u57FA\u6E96\u3067\u8AAC\u660E\uFF09"
      ].join("\n")
    },
    {
      enabled: true,
      label: "\u7D71\u5408",
      shortcut: "Ctrl+T",
      prompt: [
        "\u7D71\u5408\u56E0\u679C\u95A2\u4FC2\u30B9\u30BF\u30A4\u30EB(\u6B63\u89E3\u9078\u629E\u80A2\u3092\u4E2D\u5FC3\u306B\u3057\u3066\u3001\u6240\u898B\u3084\u75C7\u72B6\u306A\u3069\u3092\u3059\u3079\u3066\u76DB\u308A\u8FBC\u3093\u3060\u5DE8\u5927\u306A\uFF11\u3064\u306E\u30D5\u30ED\u30FC\u30C1\u30E3\u30FC\u30C8\u3002\u5F53\u7136\u7B87\u6761\u66F8\u304D\u3067\u306F\u306A\u3044\u306E\u3067\u756A\u53F7\u3092\u3075\u308B\u306A\u3069\u4E0D\u8981\u3002\u2192\u2193\u3067\u56E0\u679C\u5217\u3001\u6642\u7CFB\u5217\u306B\u30AD\u30FC\u30EF\u30FC\u30C9\u3092\u7D50\u3093\u3060\u5FE0\u5B9F\u306A\u56F3\u3092\u4F5C\u6210\u3002\u4EE5\u4E0B\u306F\u4E00\u4F8B(\u672C\u5F53\u306F\u3053\u306E2\u500D\u7A0B\u5EA6\u306E\u5206\u91CF\u3092\u671F\u5F85\u3057\u307E\u3059\u3002\u53EF\u80FD\u306A\u3089\u4ED6\u306E\u9078\u629E\u80A2\u3067\u8A00\u53CA\u3055\u308C\u3066\u3044\u308B\u5185\u5BB9\u3092\u77DB\u76FE\u306A\u304F\u7D50\u5408\u3055\u305B\u3066\u3002)",
        "\u4F8B\uFF08ASO\uFF09\uFF1A",
        "\u7CD6\u5C3F\u75C5\u30FB\u9AD8\u8840\u5727\u30FB\u9AD8\u8102\u8840\u75C7\u30FB\u55AB\u7159\u306A\u3069\u306E\u52D5\u8108\u786C\u5316\u30EA\u30B9\u30AF\u2191",
        "\u2193",
        "\u4E2D\u301C\u5927\u52D5\u8108\uFF08\u4E3B\u306B\u4E0B\u80A2\u52D5\u8108\uFF09\u3067\u52D5\u8108\u786C\u5316\u6027\u30D7\u30E9\u30FC\u30AF\u5F62\u6210\uFF08\u8102\u8CEA\u6838\uFF0B\u7DDA\u7DAD\u6027\u88AB\u819C\uFF09",
        "\u2193",
        "\u7BA1\u8154\u72ED\u7A84 \u2192 \u5B89\u9759\u6642\u306F\u8840\u6D41\u4FDD\u305F\u308C\u308B\u304C\u3001\u904B\u52D5\u6642\u306F\u9700\u8981\uFF1E\u4F9B\u7D66\u306B",
        "\u2193",
        "\u4E0B\u80A2\u306E\u9593\u6B20\u6027\u8DDB\u884C\uFF08claudication\uFF09\u3001\u3055\u3089\u306B\u306F\u5B89\u9759\u6642\u75DB\u3078\u3068\u9032\u884C",
        "\u2193",
        "\u8840\u6D41\u4E0D\u8DB3\u304C\u9AD8\u5EA6\u5316 \u2192 \u672B\u68A2\u6F70\u760D\uFF08\u8DB3\u8DBE\u5148\u7AEF\u306A\u3069\uFF09\u30FB\u76AE\u819A\u840E\u7E2E\u30FB\u58CA\u75BD",
        "\u2193",
        "\u591C\u9593\u3084\u8DB3\u6319\u4E0A\u6642\u306B\u8840\u6D41\u304C\u3055\u3089\u306B\u4F4E\u4E0B \u2192 \u5B89\u9759\u6642\u75DB\u304C\u60AA\u5316 \u2192 \u8DB3\u3092\u5782\u3089\u3057\u3066\u5BDD\u308B\u3068\u697D\u306B\u306A\u308B"
      ].join("\n")
    },
    {
      enabled: false,
      label: "\u30C6\u30F3\u30D7\u30EC4",
      shortcut: "",
      prompt: ""
    },
    {
      enabled: false,
      label: "\u30C6\u30F3\u30D7\u30EC5",
      shortcut: "",
      prompt: ""
    }
  ];
  var MODIFIER_ALIASES = {
    ctrl: "Ctrl",
    control: "Ctrl",
    alt: "Alt",
    option: "Alt",
    shift: "Shift",
    meta: "Meta",
    cmd: "Meta",
    command: "Meta"
  };
  var defaultSettings = {
    enabled: true,
    shortcutsEnabled: true,
    debugEnabled: false,
    noteVisible: true,
    searchVisible: true,
    navPrevKey: "ArrowLeft",
    navNextKey: "ArrowRight",
    revealKey: "S",
    copyKey: "Y",
    optionKeys: [...DEFAULT_OPTION_KEYS],
    position: "bottom-right",
    shortcut: "Alt+Q",
    chatOpen: false,
    chatDock: "right",
    chatApiKey: "",
    chatApiKeyEnabled: true,
    chatModel: "gpt-5-mini",
    chatTemplates: DEFAULT_CHAT_TEMPLATES,
    chatTemplateCount: 3,
    commonPrompt: "",
    hintConstraintPrompt: "\u203B400\u6587\u5B57\u4EE5\u5185\u3067\u56DE\u7B54\u3057\u3066\u304F\u3060\u3055\u3044\u3002",
    explanationLevel: "med-junior",
    explanationPrompts: DEFAULT_EXPLANATION_PROMPTS,
    themePreference: "system",
    pageAccentEnabled: true
  };
  function normalizeSettings(input) {
    if (!input) return { ...defaultSettings };
    const legacyNoteVisible = typeof input.noteHeaderVisible === "boolean" ? input.noteHeaderVisible : void 0;
    const normalizedOptionKeys = Array.isArray(input.optionKeys) && input.optionKeys.length > 0 ? input.optionKeys.map((key) => normalizeShortcut(key)).filter(Boolean) : [...defaultSettings.optionKeys];
    const optionKeys = normalizedOptionKeys.length === LEGACY_OPTION_KEYS.length && normalizedOptionKeys.every((key, index) => key === LEGACY_OPTION_KEYS[index]) ? [...DEFAULT_OPTION_KEYS] : normalizedOptionKeys;
    const normalizedRevealKey = normalizeShortcut(input.revealKey);
    return {
      enabled: typeof input.enabled === "boolean" ? input.enabled : defaultSettings.enabled,
      shortcutsEnabled: typeof input.shortcutsEnabled === "boolean" ? input.shortcutsEnabled : defaultSettings.shortcutsEnabled,
      debugEnabled: typeof input.debugEnabled === "boolean" ? input.debugEnabled : defaultSettings.debugEnabled,
      noteVisible: typeof input.noteVisible === "boolean" ? input.noteVisible : legacyNoteVisible ?? defaultSettings.noteVisible,
      searchVisible: typeof input.searchVisible === "boolean" ? input.searchVisible : defaultSettings.searchVisible,
      navPrevKey: normalizeShortcut(input.navPrevKey) || defaultSettings.navPrevKey,
      navNextKey: normalizeShortcut(input.navNextKey) || defaultSettings.navNextKey,
      revealKey: normalizedRevealKey === "Ctrl+S" ? defaultSettings.revealKey : normalizedRevealKey || defaultSettings.revealKey,
      copyKey: normalizeShortcut(input.copyKey) || defaultSettings.copyKey,
      optionKeys,
      position: isPosition(input.position) ? input.position : defaultSettings.position,
      shortcut: normalizeShortcut(input.shortcut) || defaultSettings.shortcut,
      chatOpen: typeof input.chatOpen === "boolean" ? input.chatOpen : defaultSettings.chatOpen,
      chatDock: isChatDock(input.chatDock) ? input.chatDock : defaultSettings.chatDock,
      chatApiKey: typeof input.chatApiKey === "string" ? input.chatApiKey.trim() : defaultSettings.chatApiKey,
      chatApiKeyEnabled: typeof input.chatApiKeyEnabled === "boolean" ? input.chatApiKeyEnabled : defaultSettings.chatApiKeyEnabled,
      chatModel: normalizeChatModel(input.chatModel) ?? defaultSettings.chatModel,
      chatTemplates: normalizeChatTemplates(input.chatTemplates),
      chatTemplateCount: (() => {
        const raw = typeof input.chatTemplateCount === "number" ? Math.floor(input.chatTemplateCount) : defaultSettings.chatTemplateCount;
        if (Number.isNaN(raw)) return defaultSettings.chatTemplateCount;
        return Math.min(Math.max(raw, 1), CHAT_TEMPLATE_LIMIT);
      })(),
      commonPrompt: typeof input.commonPrompt === "string" ? input.commonPrompt.trim() : defaultSettings.commonPrompt,
      hintConstraintPrompt: typeof input.hintConstraintPrompt === "string" ? input.hintConstraintPrompt.trim() : defaultSettings.hintConstraintPrompt,
      explanationLevel: isExplanationLevel(input.explanationLevel) ? input.explanationLevel : defaultSettings.explanationLevel,
      explanationPrompts: normalizeExplanationPrompts(input.explanationPrompts),
      themePreference: isThemePreference(input.themePreference) ? input.themePreference : defaultSettings.themePreference,
      pageAccentEnabled: typeof input.pageAccentEnabled === "boolean" ? input.pageAccentEnabled : defaultSettings.pageAccentEnabled
    };
  }
  function normalizeChatModel(input) {
    if (typeof input !== "string") return null;
    const trimmed = input.trim();
    if (!trimmed) return null;
    return CHAT_MODEL_OPTIONS.includes(trimmed) ? trimmed : null;
  }
  function normalizeChatTemplates(input) {
    const safeDefaults = DEFAULT_CHAT_TEMPLATES.map((template) => ({ ...template }));
    if (!Array.isArray(input)) return safeDefaults;
    const next = [];
    const count = Math.min(input.length, CHAT_TEMPLATE_LIMIT);
    for (let i = 0; i < count; i += 1) {
      const fallback = safeDefaults[i] ?? {
        enabled: false,
        label: `\u30C6\u30F3\u30D7\u30EC${i + 1}`,
        shortcut: "",
        prompt: ""
      };
      const raw = input[i];
      const enabled2 = typeof raw?.enabled === "boolean" ? raw.enabled : fallback.enabled;
      const label2 = typeof raw?.label === "string" && raw.label.trim() ? raw.label.trim() : fallback.label;
      const shortcut = normalizeShortcut(raw?.shortcut ?? "") || fallback.shortcut || "";
      const prompt = typeof raw?.prompt === "string" ? raw.prompt : fallback.prompt;
      next.push({ enabled: enabled2, label: label2, shortcut, prompt });
    }
    for (let i = next.length; i < CHAT_TEMPLATE_LIMIT; i += 1) {
      next.push(
        safeDefaults[i] ?? { enabled: false, label: `\u30C6\u30F3\u30D7\u30EC${i + 1}`, shortcut: "", prompt: "" }
      );
    }
    return next;
  }
  function isExplanationLevel(input) {
    return input === "highschool" || input === "med-junior" || input === "med-senior";
  }
  function normalizeExplanationPrompts(input) {
    const fallback = { ...DEFAULT_EXPLANATION_PROMPTS };
    if (!input || typeof input !== "object") return fallback;
    const raw = input;
    return {
      highschool: typeof raw.highschool === "string" && raw.highschool.trim() ? raw.highschool.trim() : fallback.highschool,
      "med-junior": typeof raw["med-junior"] === "string" && raw["med-junior"].trim() ? raw["med-junior"].trim() : fallback["med-junior"],
      "med-senior": typeof raw["med-senior"] === "string" && raw["med-senior"].trim() ? raw["med-senior"].trim() : fallback["med-senior"]
    };
  }
  function isThemePreference(input) {
    return input === "system" || input === "light" || input === "dark";
  }
  function normalizeShortcut(input) {
    if (!input) return "";
    const parts = input.split("+").map((part) => part.trim()).filter(Boolean);
    const modifiers = /* @__PURE__ */ new Set();
    let key = "";
    for (const part of parts) {
      const lower = part.toLowerCase();
      const mapped = MODIFIER_ALIASES[lower];
      if (mapped) {
        modifiers.add(mapped);
        continue;
      }
      key = normalizeKeyLabel(part);
    }
    if (!key) return "";
    const ordered = MODIFIER_LABELS.filter((label2) => modifiers.has(label2));
    return [...ordered, key].join("+");
  }
  function shortcutFromEvent(event) {
    const modifiers = MODIFIER_LABELS.filter((label2) => {
      if (label2 === "Ctrl") return event.ctrlKey;
      if (label2 === "Alt") return event.altKey;
      if (label2 === "Shift") return event.shiftKey;
      if (label2 === "Meta") return event.metaKey;
      return false;
    });
    const key = normalizeKeyLabel(event.key);
    if (!key || key === "Ctrl" || key === "Alt" || key === "Shift" || key === "Meta") {
      return "";
    }
    return [...modifiers, key].join("+");
  }
  function isShortcutMatch(event, shortcut) {
    const normalized = normalizeShortcut(shortcut);
    if (!normalized) return false;
    const parts = normalized.split("+");
    const key = parts.pop();
    if (!key) return false;
    const modifiers = new Set(parts);
    if (event.ctrlKey !== modifiers.has("Ctrl")) return false;
    if (event.altKey !== modifiers.has("Alt")) return false;
    if (event.shiftKey !== modifiers.has("Shift")) return false;
    if (event.metaKey !== modifiers.has("Meta")) return false;
    const eventKey = normalizeKeyLabel(event.key);
    return eventKey === key;
  }
  function normalizeKeyLabel(raw) {
    if (!raw) return "";
    if (raw === " ") return "Space";
    if (raw.length === 1) return raw.toUpperCase();
    const lower = raw.toLowerCase();
    if (lower === "escape") return "Escape";
    if (lower === "esc") return "Escape";
    if (lower === "arrowup") return "ArrowUp";
    if (lower === "arrowdown") return "ArrowDown";
    if (lower === "arrowleft") return "ArrowLeft";
    if (lower === "arrowright") return "ArrowRight";
    if (lower === "enter") return "Enter";
    if (lower === "tab") return "Tab";
    if (lower === "backspace") return "Backspace";
    return raw;
  }
  function isPosition(value) {
    return value === "top-left" || value === "top-right" || value === "bottom-left" || value === "bottom-right";
  }
  function isChatDock(value) {
    return value === "left" || value === "right";
  }

  // src/core/reflection.ts
  var QB_REFLECTION_STORAGE_KEY = "qb_support_reflections_v1";
  var QB_REFLECTION_IMAGE_STORAGE_PREFIX = "qb_support_reflection_images_v1:";
  var QB_REFLECTION_PDF_ID = "Vital_Step2CK";
  var QB_REFLECTION_SCHEMA_VERSION = 1;
  var QB_REFLECTION_CACHE_MAX_ENTRIES = 1e3;
  function getReflectionImageStorageKey(questionId) {
    return `${QB_REFLECTION_IMAGE_STORAGE_PREFIX}${questionId}`;
  }
  function getReflectionQuestionId(url, fallbackId) {
    try {
      const parsed = new URL(url);
      const questionId = parsed.searchParams.get("question_id")?.trim();
      if (questionId) return questionId;
    } catch {
    }
    return String(fallbackId ?? "").trim();
  }
  function getCanonicalQuestionUrl(url, questionId) {
    try {
      const parsed = new URL(url);
      parsed.search = "";
      parsed.hash = "";
      if (questionId) parsed.searchParams.set("question_id", questionId);
      return parsed.toString();
    } catch {
      return url;
    }
  }
  function buildReflectionRecord(input) {
    const now = input.now ?? (/* @__PURE__ */ new Date()).toISOString();
    return {
      schemaVersion: QB_REFLECTION_SCHEMA_VERSION,
      source: "QB_support",
      questionId: input.questionId,
      questionCode: input.info?.id ?? input.snapshot?.id ?? input.existing?.questionCode ?? null,
      questionUrl: getCanonicalQuestionUrl(input.url, input.questionId),
      questionText: input.snapshot?.questionText ?? input.existing?.questionText ?? null,
      optionTexts: input.snapshot?.optionTexts ?? input.existing?.optionTexts ?? [],
      pageRef: input.info?.pageRef ?? input.snapshot?.pageRef ?? input.existing?.pageRef ?? null,
      tags: input.info?.tags ?? input.snapshot?.tags ?? input.existing?.tags ?? [],
      reflection: input.reflection,
      pdfId: QB_REFLECTION_PDF_ID,
      pdfRefs: input.existing?.pdfRefs ?? [],
      createdAt: input.existing?.createdAt ?? now,
      updatedAt: now
    };
  }
  function pruneReflectionStore(store, maxEntries = QB_REFLECTION_CACHE_MAX_ENTRIES) {
    const entries = Object.entries(store);
    if (entries.length <= maxEntries) return store;
    entries.sort(([, a], [, b]) => b.updatedAt.localeCompare(a.updatedAt));
    return Object.fromEntries(entries.slice(0, maxEntries));
  }

  // src/core/qbCopy.ts
  var LETTERS = "abcdefghi";
  var FULLWIDTH = "\uFF41\uFF42\uFF43\uFF44\uFF45\uFF46\uFF47\uFF48\uFF49";
  var OLD_OPTIONS = ".multiple-answer-options li, .single-answer-options li";
  var OURS = "#qb-support-root, #qb-support-reflection, #qb-support-reflection-lightbox, #qb-support-chat-root, #qb-support-chat-toggle, #qb-support-chat-templates, .qb-support-chat-resizer, .qb-support-chat-overlay-handle, .qb-support-copy-button, .qb-support-copy-toast, .qb-support-copy-buffer, #uw-support-settings-panel, #uw-support-settings-btn, #uw-support-chat, #uw-support-capture-toast, [data-uw-support], [data-uw-support-qb-sources], .uw-support-note-reference-inline, #uw-support-note-references, #uw-support-result-feedback";
  var HINT = "\u7D76\u5999\u306A\u30D2\u30F3\u30C8\uFF08\u7B54\u3048\u3042\u308A\u304D\u3067\u306A\u304F\u3001\u6240\u898B\u3084\u75C7\u72B6\u304B\u3089\u63A8\u8AD6\u3059\u308B\u8996\u70B9\u3067\u601D\u8003\u529B\u3092\u990A\u3046\u7B54\u3048\u306B\u8FEB\u308A\u3059\u304E\u306A\u3044\u3082\u306E\uFF09\u3092\u3069\u3046\u305E\u3002\u4ECA\u306E\u8003\u5BDF\u306F\u4EE5\u4E0B\u3067\u3059\u3002\n\u30FB";
  var squash = (value) => String(value || "").replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
  var ours = (el) => !!el?.closest?.(OURS);
  var ownText = (el) => Array.from(el.querySelectorAll(OURS)).filter((own) => !own.parentElement?.closest(OURS)).reduce((text, own) => text.replace(own.innerText, ""), el.innerText);
  var enabled = (el) => el.getAttribute("aria-disabled") !== "true" && !el.disabled;
  var shown = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  var label = (text) => {
    const ch = String(text || "").trim().charAt(0).toLowerCase();
    const i = FULLWIDTH.indexOf(ch);
    return i >= 0 ? LETTERS[i] : LETTERS.includes(ch) && ch ? ch : "";
  };
  var letters = (text) => [...String(text || "").matchAll(/[a-iａ-ｉ]/g)].map((m) => label(m[0])).filter(Boolean);
  var labelSpan = (row) => Array.from(row.querySelectorAll("span")).find(
    (s) => !s.closest(".html_renderer") && /^[a-iａ-ｉ]$/i.test(squash(s.textContent))
  );
  function options(doc) {
    const old = Array.from(doc.querySelectorAll(OLD_OPTIONS)).filter((li) => !ours(li));
    if (old.length) {
      return old.map((li) => ({ row: li, body: li.querySelector(".ans") || li, old: true }));
    }
    return Array.from(doc.querySelectorAll("button")).filter((b) => enabled(b) && !ours(b) && b.querySelector(".html_renderer") && labelSpan(b)).map((b) => ({ row: b, body: b, old: false }));
  }
  function choiceOf(option, index) {
    if (option.old) {
      const text = squash(option.body.innerText || option.body.textContent);
      const letter = label(text) || LETTERS[index];
      return {
        letter,
        text: text.replace(/^[a-iａ-ｉ][\s.．、]*/i, ""),
        selected: option.body.classList.contains("active")
      };
    }
    const row = option.row;
    const pressed = row.getAttribute("aria-pressed") === "true" || row.getAttribute("aria-checked") === "true" || /\b(selected|active)\b|qb-green/.test(row.className);
    return {
      letter: label(labelSpan(row)?.textContent) || LETTERS[index],
      text: squash(row.querySelector(".html_renderer")?.innerText),
      selected: pressed
    };
  }
  function stemNode(doc, opts) {
    const old = doc.querySelector(".question-content .body");
    if (old) return old;
    const first = opts[0]?.row;
    if (!first) return null;
    return Array.from(doc.querySelectorAll(".html_renderer")).filter(
      (node) => !ours(node) && !node.closest("button") && node.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING
    ).pop() || null;
  }
  function textElement(doc, test) {
    const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_TEXT);
    let node;
    while (node = walker.nextNode()) {
      const text = squash(node.nodeValue);
      const parent = node.parentElement;
      if (text && test(text) && !ours(parent) && shown(parent)) return parent;
    }
    return null;
  }
  function explanationNode(doc, opts, stem) {
    const old = doc.querySelector("#resultcontent, .resultcontent, .resultContent, .result-content");
    if (old && shown(old) && squash(ownText(old)).replace(/^解説\s*/, "")) return old;
    const heading = textElement(doc, (text) => text === "\u89E3\u8AAC");
    if (!heading) return null;
    const question = (el) => opts.some((o) => el.contains(o.row)) || el.contains(stem);
    let node = heading;
    while (node.parentElement && node.parentElement !== doc.body && !question(node.parentElement)) {
      node = node.parentElement;
    }
    if (question(node)) return null;
    return squash(ownText(node)).length > squash(heading.innerText).length + 20 ? node : null;
  }
  function answerOf(doc) {
    const pattern = /正解[\s:：]*([a-iａ-ｉ](?:[\s,，、・]*[a-iａ-ｉ])*)/;
    for (const start2 of [doc.getElementById("answerSection"), textElement(doc, (t) => /^正解[：:]/.test(t))]) {
      if (!shown(start2)) continue;
      let el = start2;
      for (let depth = 0; el && depth < 4; el = el.parentElement, depth++) {
        const match = squash(el.innerText).match(pattern);
        if (match) return letters(match[1]).join(", ");
      }
    }
    return "";
  }
  function readCopyQuestion(doc) {
    const opts = options(doc);
    if (!opts.length) return null;
    const stem = stemNode(doc, opts);
    const text = squash(stem?.innerText);
    if (!stem || !text) return null;
    const choices = opts.map(choiceOf);
    const explanation = explanationNode(doc, opts, stem);
    const answer = answerOf(doc);
    const answered = !!(explanation || answer);
    const history = answered && squash(doc.body.innerText).match(
      /\d{4}\/\d{1,2}\/\d{1,2}\s+([a-iａ-ｉ](?:[\s,，、・]*[a-iａ-ｉ])*)\s+(?:正解|不正解)/
    );
    const selected = choices.filter((c) => c.selected).map((c) => c.letter).join(", ") || (history ? letters(history[1]).join(", ") : "");
    return {
      stem: text,
      choices: choices.map(({ letter, text: text2 }) => ({ letter, text: text2 })),
      answered,
      answer: answered ? answer : "",
      selected: answered ? selected : "",
      explanation: answered ? squash(explanation && ownText(explanation)).replace(/^解説\s*/, "") : ""
    };
  }
  var plain = (value) => String(value ?? "").replace(/\*([^*\n]+)\*/g, "$1");
  var choiceText = (value) => plain(value).replace(/\s*\(?\s*\d+(?:\.\d+)?\s*%\s*\)?\s*$/g, "").trim();
  function copyText(q) {
    const question = [plain(q.stem), q.choices.map((c) => `${c.letter}. ${choiceText(c.text)}`).join("\n")].join("\n\n");
    if (!q.answered) return `${question}

${HINT}`;
    const own = q.selected && q.selected !== q.answer ? `\uFF08\u81EA\u5206\u306E\u89E3\u7B54: ${q.selected}\uFF09` : "";
    const long = q.explanation.length > 2e4;
    const expl = plain(q.explanation).slice(0, 2e4) + (long ? "\n[Explanation truncated at 20,000 characters.]" : "");
    return [question, `\u6B63\u89E3: ${q.answer}${own}`, expl && `\u89E3\u8AAC:
${expl}`].filter(Boolean).join("\n\n");
  }

  // src/lib/pageImageDb.ts
  var DB_NAME = "qb_support_reflections";
  var DB_VERSION = 1;
  var LEGACY_DB_NAME = "qb_support_reflection_images";
  var IMAGES = "questions";
  var RECORDS = "records";
  var RELAY = "relay";
  var LEGACY_WAIT_MS = 1200;
  var LEGACY_RETRY_MS = 3e4;
  var DB_BLOCKED_MESSAGE = "QB \u306E\u53E4\u3044\u30BF\u30D6\u304C\u4FDD\u5B58\u5148\u3092\u4F7F\u3063\u3066\u3044\u307E\u3059\u3002QB \u306E\u30BF\u30D6\u3092\u3059\u3079\u3066\u9589\u3058\u3066\u958B\u304D\u76F4\u3057\u3066\u304F\u3060\u3055\u3044";
  var IMAGE_NAME_TAKEN = "image name taken";
  var current = null;
  function openDb() {
    if (!current) {
      let block = () => void 0;
      const blocked = new Promise((_, reject) => {
        block = reject;
      });
      blocked.catch(() => void 0);
      const entry = { db: Promise.resolve(), ready: false, blocked };
      entry.db = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, DB_VERSION);
        request.onupgradeneeded = () => {
          for (const name of [IMAGES, RECORDS, RELAY]) {
            if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name);
          }
        };
        request.onsuccess = () => {
          const db = request.result;
          entry.ready = true;
          db.onversionchange = () => {
            db.close();
            if (current === entry) current = null;
          };
          resolve(db);
        };
        request.onerror = () => {
          if (current === entry) current = null;
          reject(request.error || new Error("IndexedDB open failed"));
        };
        request.onblocked = () => block(new Error(DB_BLOCKED_MESSAGE));
      });
      entry.db.catch(() => void 0);
      current = entry;
    }
    return current.ready ? current.db : Promise.race([current.db, current.blocked]);
  }
  var legacy = null;
  var legacyFallback;
  var legacyRetryAt = 0;
  function openLegacy() {
    if (legacy) return legacy;
    if (Date.now() < legacyRetryAt) return Promise.resolve(legacyFallback);
    const attempt = new Promise((resolve) => {
      let settled = false;
      let absent = false;
      const finish = (db) => {
        if (!settled) {
          settled = true;
          resolve(db);
        }
      };
      let request;
      try {
        request = indexedDB.open(LEGACY_DB_NAME);
      } catch {
        finish(void 0);
        return;
      }
      request.onupgradeneeded = () => {
        absent = true;
        try {
          request.transaction?.abort();
        } catch {
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          if (legacy === attempt) legacy = null;
        };
        if (settled) {
          db.close();
          return;
        }
        finish(db);
      };
      request.onerror = () => finish(absent ? null : void 0);
      request.onblocked = () => finish(void 0);
      window.setTimeout(() => finish(void 0), LEGACY_WAIT_MS);
    });
    legacy = attempt;
    attempt.then((db) => {
      if (!db && legacy === attempt) {
        legacy = null;
        legacyFallback = db;
        legacyRetryAt = Date.now() + LEGACY_RETRY_MS;
      }
    });
    return attempt;
  }
  function readRequest(db, storeName, make) {
    return new Promise((resolve, reject) => {
      const request = make(db.transaction(storeName, "readonly").objectStore(storeName));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  function cursorAll(db, storeName) {
    return new Promise((resolve, reject) => {
      const out = [];
      const request = db.transaction(storeName, "readonly").objectStore(storeName).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) {
          resolve(out);
          return;
        }
        out.push([String(cursor.key), cursor.value]);
        cursor.continue();
      };
      request.onerror = () => reject(request.error);
    });
  }
  async function legacyRead(storeName, read, fallback, onUnavailable) {
    try {
      const db = await openLegacy();
      if (db === void 0) onUnavailable?.();
      if (!db || !db.objectStoreNames.contains(storeName)) return fallback;
      return await read(db);
    } catch {
      onUnavailable?.();
      return fallback;
    }
  }
  async function get(storeName, key) {
    return readRequest(await openDb(), storeName, (store) => store.get(key));
  }
  function legacyGet(storeName, key, onUnavailable) {
    return legacyRead(storeName, (db) => readRequest(db, storeName, (store) => store.get(key)), void 0, onUnavailable);
  }
  async function put(storeName, key, value) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      tx.objectStore(storeName).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error("IndexedDB write aborted"));
    });
  }
  async function all(storeName) {
    return cursorAll(await openDb(), storeName);
  }
  function legacyAll(storeName) {
    return legacyRead(storeName, (db) => cursorAll(db, storeName), []);
  }
  var newer = (a, b) => {
    if (a === void 0) return b;
    if (b === void 0) return a;
    return String(b?.updatedAt ?? "") >= String(a?.updatedAt ?? "") ? b : a;
  };
  function pageCurrentImagesGet(key) {
    return get(IMAGES, key);
  }
  async function pageImagesGet(key, onCurrent, onUnavailable) {
    const currentRead = pageCurrentImagesGet(key).then((images) => {
      if (images) onCurrent?.(images);
      return images;
    });
    const [current2, old] = await Promise.all([currentRead, legacyGet(IMAGES, key, onUnavailable)]);
    return { ...old ?? {}, ...current2 ?? {} };
  }
  async function pageImagesPut(key, imageName, record) {
    const incoming = record?.sha256;
    const old = (await legacyGet(IMAGES, key) ?? {})[imageName];
    if (old?.sha256 && incoming && old.sha256 !== incoming) throw new Error(IMAGE_NAME_TAKEN);
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IMAGES, "readwrite");
      const store = tx.objectStore(IMAGES);
      let merged = {};
      let taken = false;
      const read = store.get(key);
      read.onsuccess = () => {
        const held = (read.result ?? {})[imageName];
        if (held?.sha256 && incoming && held.sha256 !== incoming) {
          taken = true;
          tx.abort();
          return;
        }
        merged = { ...read.result ?? {}, [imageName]: record };
        store.put(merged, key);
      };
      tx.oncomplete = () => resolve(merged);
      tx.onerror = () => reject(taken ? new Error(IMAGE_NAME_TAKEN) : tx.error);
      tx.onabort = () => reject(taken ? new Error(IMAGE_NAME_TAKEN) : tx.error || new Error("IndexedDB write aborted"));
    });
  }
  function pageCurrentRecordGet(questionId) {
    return get(RECORDS, questionId);
  }
  async function pageRecordGet(questionId, onCurrent) {
    const currentRead = pageCurrentRecordGet(questionId).then((record) => {
      if (record !== void 0) onCurrent?.(record);
      return record;
    });
    const [current2, old] = await Promise.all([currentRead, legacyGet(RECORDS, questionId)]);
    return newer(old, current2);
  }
  function pageRecordPut(questionId, record) {
    return put(RECORDS, questionId, record);
  }
  async function pageRecordsAll() {
    const [current2, old] = await Promise.all([all(RECORDS), legacyAll(RECORDS)]);
    const out = new Map(old);
    for (const [key, value] of current2) out.set(key, newer(out.get(key), value));
    return [...out];
  }
  async function pageImageStoreKeys() {
    const keys = (db) => readRequest(db, IMAGES, (store) => store.getAllKeys());
    const [current2, old] = await Promise.all([openDb().then(keys), legacyRead(IMAGES, keys, [])]);
    return [...new Set([...current2, ...old].map(String))];
  }
  async function relayMarkGet(key) {
    return await get(RELAY, key) ?? await legacyGet(RELAY, key);
  }
  function relayMarkPut(key, value) {
    return put(RELAY, key, value);
  }

  // src/core/moshiDom.ts
  var MOSHI_HOST = "moshi.medilink-study.com";
  var MOSHI_REVIEW_PATH = "/kokushi/review/answer";
  function getLegacyMoshiReflectionImagePrefix(legacyQuestionId) {
    const match = legacyQuestionId.match(/^moshi:kokushi-mm(\d+):(\d+)$/);
    return match ? `QB_MM${match[1]}_${match[2]}_reflection_` : null;
  }
  function detectMoshiLegacyContamination(input) {
    const legacyImagePrefix = input.legacyImagePrefix ?? null;
    const hasLegacyImageMarker = Boolean(
      legacyImagePrefix && input.reflection.includes(`![[${legacyImagePrefix}`)
    );
    const hasLegacyImageRecord = Boolean(
      legacyImagePrefix && input.savedImageNames.some((name) => name.startsWith(legacyImagePrefix))
    );
    const hasVerifiedLegacyText = Boolean(
      input.verifiedReflectionFragments?.some(
        (fragment) => input.reflection.includes(fragment)
      )
    );
    const duplicatesLegacyText = Boolean(
      input.reflection.trim() && input.legacyReflection?.trim() && input.reflection === input.legacyReflection
    );
    return {
      hasLegacyImageMarker,
      hasLegacyImageRecord,
      hasVerifiedLegacyText,
      duplicatesLegacyText,
      shouldSuppress: hasLegacyImageMarker || hasLegacyImageRecord || hasVerifiedLegacyText || duplicatesLegacyText
    };
  }
  function isMoshiHost(url) {
    try {
      return new URL(url).hostname === MOSHI_HOST;
    } catch {
      return false;
    }
  }
  function isMoshiReviewPage(url) {
    try {
      const parsed = new URL(url);
      return parsed.hostname === MOSHI_HOST && parsed.pathname === MOSHI_REVIEW_PATH;
    } catch {
      return false;
    }
  }
  function extractMoshiReflectionData(doc, url) {
    if (!isMoshiReviewPage(url)) return null;
    let rawQuestionId = null;
    try {
      rawQuestionId = new URL(url).searchParams.get("question_id")?.trim() ?? null;
    } catch {
      return null;
    }
    if (!rawQuestionId || !/^\d+$/.test(rawQuestionId)) return null;
    const root2 = doc.querySelector("#vue-container");
    if (!root2) return null;
    const examNumber = extractExamNumber(doc);
    const questionNumber = normalizeText(root2.querySelector(".h3label h3"));
    const identity = buildMoshiReflectionIdentity(
      examNumber,
      rawQuestionId,
      questionNumber
    );
    if (!identity) return null;
    const questionCode = `MM${examNumber}_${identity.displayNumber}`;
    const progressText = normalizeText(root2.querySelector(".h2label h2"));
    const questionText = normalizeText(root2.querySelector(".question"));
    const optionTexts = Array.from(
      root2.querySelectorAll(".choice-table .checkAns")
    ).map((element) => normalizeText(element)).filter((value) => Boolean(value));
    const imageUrls = Array.from(
      root2.querySelectorAll(".question img, .choice-table img")
    ).map((image) => image.currentSrc || image.src).filter(Boolean);
    const now = Date.now();
    return {
      questionId: identity.questionId,
      legacyQuestionId: identity.legacyQuestionId === identity.questionId ? null : identity.legacyQuestionId,
      info: {
        id: questionCode,
        progressText,
        pageRef: null,
        optionCount: optionTexts.length || null,
        tags: ["moshi", `kokushi-mm${examNumber}`],
        updatedAt: now
      },
      snapshot: {
        id: questionCode,
        url,
        questionText,
        imageUrls,
        optionTexts,
        progressText,
        pageRef: null,
        tags: ["moshi", `kokushi-mm${examNumber}`],
        updatedAt: now
      }
    };
  }
  function buildMoshiReflectionIdentity(examNumber, rawQuestionId, questionNumber) {
    const namespace = `moshi:kokushi-mm${examNumber}`;
    const displayNumber = normalizeMoshiQuestionNumber(questionNumber);
    if (!displayNumber) return null;
    return {
      questionId: `${namespace}:${displayNumber}`,
      legacyQuestionId: `${namespace}:${rawQuestionId}`,
      displayNumber
    };
  }
  function getMoshiReflectionPlacement(doc) {
    const navigation = doc.querySelector(
      "#vue-container .qwrap section .btn-group"
    );
    if (navigation?.parentNode) {
      return { parent: navigation.parentNode, before: navigation };
    }
    const section = doc.querySelector("#vue-container .qwrap section");
    return section ? { parent: section, before: null } : null;
  }
  function extractExamNumber(doc) {
    const feedbackLinks = Array.from(
      doc.querySelectorAll("a[href^='mailto:']")
    );
    for (const link of feedbackLinks) {
      const value = safeDecode(link.getAttribute("href") ?? "");
      const match = value.match(/第\s*(\d+)\s*回/);
      if (match) return match[1];
    }
    return "1";
  }
  function normalizeText(element) {
    const value = element?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    return value || null;
  }
  function normalizeMoshiQuestionNumber(value) {
    const normalized = String(value ?? "").normalize("NFKC").replace(/\s+/g, "").toUpperCase();
    return /^[A-Z]-\d+$/.test(normalized) ? normalized : null;
  }
  function safeDecode(value) {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }

  // src/lib/webext.ts
  var globalApi = globalThis;
  var webext = globalApi.browser ?? globalApi.chrome ?? {};
  function getStorageArea(preferSync = true) {
    const storage = webext.storage;
    if (!storage) return null;
    if (preferSync && storage.sync) return storage.sync;
    return storage.local ?? storage.sync ?? null;
  }
  function promisify(runner) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const callback = (value) => {
        if (settled) return;
        settled = true;
        const error = webext.runtime?.lastError;
        if (error?.message) {
          reject(new Error(error.message));
          return;
        }
        resolve(value);
      };
      try {
        const result = runner(callback);
        if (result && typeof result.then === "function") {
          result.then((value) => {
            if (settled) return;
            settled = true;
            resolve(value);
          }).catch((error) => {
            if (settled) return;
            settled = true;
            reject(error);
          });
        }
      } catch (error) {
        if (settled) return;
        settled = true;
        reject(error);
      }
    });
  }
  function storageGet(area, key) {
    if (area.get.length <= 1) {
      try {
        const result = area.get(key);
        if (result && typeof result.then === "function") {
          return result;
        }
        return Promise.resolve(result);
      } catch (error) {
        return Promise.reject(error);
      }
    }
    return promisify((callback) => area.get(key, callback));
  }
  function storageSet(area, items) {
    if (area.set.length <= 1) {
      try {
        const result = area.set(items);
        if (result && typeof result.then === "function") {
          return result;
        }
        return Promise.resolve();
      } catch (error) {
        return Promise.reject(error);
      }
    }
    return promisify((callback) => area.set(items, callback));
  }
  function getManifest() {
    return webext.runtime?.getManifest ? webext.runtime.getManifest() : null;
  }
  function sendRuntimeMessage(message) {
    const runtime = webext.runtime;
    if (!runtime?.sendMessage) return Promise.resolve(void 0);
    const sendMessage = runtime.sendMessage;
    if (sendMessage.length <= 1) {
      try {
        const result = sendMessage(message);
        if (result && typeof result.then === "function") {
          return result;
        }
        return Promise.resolve(result);
      } catch (error) {
        return Promise.reject(error);
      }
    }
    return promisify((callback) => sendMessage(message, callback));
  }

  // src/content.ts
  var STORAGE_KEY = "qb_support_settings_v1";
  var CHAT_ENABLED = true;
  var ROOT_ID = "qb-support-root";
  var MARKER_ID = "qb-support-marker";
  var REFLECTION_CONTAINER_ID = "qb-support-reflection";
  var REFLECTION_LIGHTBOX_ID = "qb-support-reflection-lightbox";
  var REFLECTION_SAVE_DEBOUNCE_MS = 500;
  var REFLECTION_IMAGE_MAX_BYTES = 12e6;
  var VERIFIED_MOSHI_LEGACY_RECORDS = {
    "moshi:kokushi-mm1:14": {
      ownerQuestionId: "moshi:kokushi-mm1:A-14",
      reflectionFragments: [
        "\u507D\u819C\u6027\u8178\u708E\u306F\u6297\u83CC\u85AC\u3092\u7D4C\u53E3\u6295\u4E0E\u4EE5\u5916\u3067\u3082\u751F\u3058\u3046\u308B"
      ]
    }
  };
  var CHAT_ROOT_ID = "qb-support-chat-root";
  var CHAT_TOGGLE_ID = "qb-support-chat-toggle";
  var CHAT_DOCK_CLASS = "qb-support-chat-dock";
  var CHAT_RESIZER_ID = "qb-support-chat-resizer";
  var CHAT_OVERLAY_HANDLE_ID = "qb-support-chat-overlay-handle";
  var CHAT_TEMPLATE_ID = "qb-support-chat-templates";
  var CHAT_TOGGLE_SHORTCUT = "Q";
  var CHAT_INPUT_TOGGLE_SHORTCUT = "Ctrl+Enter";
  var CHAT_NEW_SHORTCUT = "Ctrl+N";
  var CHAT_TEMPLATE_MAX = 5;
  var CHAT_DOCK_MIN_WIDTH = 320;
  var CHAT_DOCK_TARGET_RATIO = 0.45;
  var CHAT_DOCK_GAP = 20;
  var QB_ACTION_ORIGIN = "https://input.medilink-study.com";
  var QB_TOP_ORIGIN = "https://qb.medilink-study.com";
  var FIREBASE_SETTINGS_VERSION = 1;
  var BACKEND_DEFAULT_MODEL = "gpt-5-mini";
  var BACKEND_ALLOWED_MODELS = ["gpt-5-mini", "gpt-4.1"];
  var DEFAULT_BACKEND_URL = "https://ipad-qb-support-400313981210.asia-northeast1.run.app";
  var USAGE_META_EMAIL = "ymgtsny7@gmail.com";
  var AUTH_STORAGE_KEY = "qb_support_auth_session_v1";
  var AUTH_SESSION_TIMEOUT_MS = 12e4;
  var AUTH_SESSION_POLL_INTERVAL_MS = 1e3;
  var AUTH_SESSION_FALLBACK_MS = 6 * 60 * 60 * 1e3;
  var EXPLANATION_LEVEL_LABELS = {
    highschool: "\u9AD8\u6821\u751F\u3067\u3082\u308F\u304B\u308B",
    "med-junior": "\u533B\u5B66\u90E8\u4F4E\u5B66\u5E74",
    "med-senior": "\u533B\u5B66\u90E8\u9AD8\u5B66\u5E74\u301C\u7814\u4FEE\u533B"
  };
  var settings = { ...defaultSettings };
  var currentInfo = null;
  var currentSnapshot = null;
  var root = null;
  var panel = null;
  var launcher = null;
  var infoFields = {};
  var statusField = null;
  var chatRoot = null;
  var chatPanel = null;
  var chatToggle = null;
  var chatMessagesEl = null;
  var chatInput = null;
  var lastHintDraftSource = null;
  var chatSendButton = null;
  var chatStatusField = null;
  var chatInputWrap = null;
  var chatApiInput = null;
  var chatApiKeyToggle = null;
  var chatApiKeyVisibilityButton = null;
  var chatApiKeyStatus = null;
  var chatModelInput = null;
  var chatHeaderModelSelect = null;
  var chatSettingsPanel = null;
  var chatSettingsButton = null;
  var chatSettingsOpen = false;
  var chatApiKeyVisible = false;
  var chatAuthPromptActive = false;
  var chatTemplateBar = null;
  var chatTemplateRows = [];
  var templateCountLabel = null;
  var templateAddButton = null;
  var templateRemoveButton = null;
  var hintQuickButton = null;
  var chatResizer = null;
  var chatOverlayHandle = null;
  var chatHistory = [];
  var chatFallback = new ChatFallback();
  var chatQuestionId = null;
  var chatRequestPending = false;
  var chatComposing = false;
  var chatLayoutBound = false;
  var chatAutoScrollEnabled = true;
  var chatScrollProgrammatic = false;
  var chatLastScrollTop = 0;
  var chatDockWidth = 0;
  var chatResizeActive = false;
  var lastChatOpen = false;
  var lastChatLayout = null;
  var chatLastResponseId = null;
  var activeChatRequestId = null;
  var activeChatPort = null;
  var shortcutsToggle = null;
  var debugToggle = null;
  var noteToggle = null;
  var searchToggle = null;
  var pageAccentToggle = null;
  var themeToggle = null;
  var navPrevInput = null;
  var navNextInput = null;
  var revealInput = null;
  var copyInput = null;
  var copyButton = null;
  var optionInputs = [];
  var authProfile = null;
  var authStatusField = null;
  var authMetaField = null;
  var authSyncField = null;
  var authSignInButton = null;
  var authSignOutButton = null;
  var authInitialized = false;
  var authSyncTimer = null;
  var authSyncInFlight = false;
  var authSyncPending = false;
  var authRemoteFetchPending = false;
  var authNetworkBound = false;
  var remoteSettingsLoadedFor = null;
  var authAccessToken = null;
  var explanationLevelSelect = null;
  var explanationPromptInputs = {};
  var commonPromptInput = null;
  var shortcutSectionEl = null;
  var displaySectionEl = null;
  var templateSectionEl = null;
  var explanationSectionEl = null;
  var authSectionEl = null;
  var themeQuery = null;
  var contentThemeRepairFrame = null;
  var reflectionRenderQuestionId = null;
  var reflectionSaveChain = Promise.resolve();
  var reflectionMirrorChain = Promise.resolve();
  var start = () => {
    logInjectionOnce();
    ensureMarker();
    logFramesOnce();
    attachMessageHandlers();
    removeHeaderGearButton();
    if (isMoshiHost2()) {
      if (window === window.top && isMoshiReviewPage(location.href)) {
        initMoshi().catch((error) => console.warn("[QB_SUPPORT] moshi init failed", error));
      }
      return;
    }
    if (isQbHost()) {
      init().catch((error) => console.warn("[QB_SUPPORT] init failed", error));
      return;
    }
    if (isInputHost()) {
      initFrame().catch((error) => console.warn("[QB_SUPPORT] frame init failed", error));
    }
  };
  async function initMoshi() {
    document.documentElement.dataset.qbSite = "moshi";
    await loadSettings();
    ensureThemeListener();
    applyTheme();
    toggleMarker(settings.debugEnabled);
    refreshQuestionInfo();
    startObservers();
    attachMoshiShortcutHandlers();
  }
  function attachMoshiShortcutHandlers() {
    window.addEventListener(
      "keydown",
      (event) => {
        if (!settings.shortcutsEnabled) return;
        const isTyping = isTypingTarget(event.target) || isTypingTarget(document.activeElement) || isTypingDeep(event);
        if (isTyping || event.isComposing) return;
        const eventBaseKey = getEventBaseKey(event);
        const navPrevMatch = isShortcutMatch(event, settings.navPrevKey) || isShortcutMatch(event, defaultSettings.navPrevKey);
        const navNextMatch = isShortcutMatch(event, settings.navNextKey) || isShortcutMatch(event, defaultSettings.navNextKey);
        const optionIndex = settings.optionKeys.findIndex(
          (shortcut) => isShortcutMatch(event, shortcut) || isPlainShortcutMatch(event, shortcut, eventBaseKey)
        );
        const revealMatch = isShortcutMatch(event, settings.revealKey) || isPlainShortcutMatch(event, settings.revealKey, eventBaseKey) || isShortcutMatch(event, defaultSettings.revealKey) || isPlainShortcutMatch(event, defaultSettings.revealKey, eventBaseKey);
        let action = null;
        let target = null;
        if (optionIndex >= 0) {
          action = "option";
          target = getMoshiOptionTargets()[optionIndex] ?? null;
        } else if (navPrevMatch) {
          action = "prev";
          target = getMoshiControl("prev");
        } else if (navNextMatch) {
          action = "next";
          target = getMoshiControl("next");
        } else if (revealMatch) {
          action = "reveal";
          target = getMoshiControl("reveal");
        }
        if (!action) return;
        consumeShortcutEvent(event);
        console.log("[QB_SUPPORT][moshi-shortcut]", {
          action,
          key: eventBaseKey,
          optionIndex: optionIndex >= 0 ? optionIndex : null,
          target: describeElement(target),
          url: location.href
        });
        if (target) {
          clickWithFallback(target, { tag: `moshi-${action}`, logAlways: true });
        }
      },
      { capture: true }
    );
  }
  function getMoshiOptionTargets() {
    return Array.from(
      document.querySelectorAll(
        "#vue-container .choiceAns .choice-table .choice-cell"
      )
    ).filter(isMoshiShortcutTargetAvailable);
  }
  function getMoshiControl(action) {
    const selector = action === "prev" ? "#vue-container .btn-group .btn-prev:not(.hidden) a" : action === "next" ? "#vue-container .btn-group .btn-next:not(.hidden) a" : "#vue-container .btn-group a, #vue-container .btn-group button";
    const candidates = Array.from(
      document.querySelectorAll(selector)
    ).filter(isMoshiShortcutTargetAvailable);
    if (action !== "reveal") return candidates[0] ?? null;
    const revealLabels = [
      "\u89E3\u7B54\u3092\u78BA\u8A8D\u3059\u308B",
      "\u89E3\u7B54\u3092\u78BA\u8A8D",
      "\u89E3\u7B54\u3059\u308B",
      "\u89E3\u8AAC\u3092\u898B\u308B",
      "\u30EA\u30C8\u30E9\u30A4"
    ];
    return candidates.find((element) => {
      const text = (element.textContent ?? "").replace(/\s+/g, " ").trim();
      return revealLabels.some((label2) => text.includes(label2));
    }) ?? null;
  }
  function isMoshiShortcutTargetAvailable(element) {
    if (element.closest(".hidden")) return false;
    if (element.getAttribute("aria-disabled") === "true") return false;
    if ("disabled" in element && element.disabled) return false;
    return window.getComputedStyle(element).visibility !== "hidden";
  }
  async function init() {
    const loaded = loadSettings();
    const inTime = await Promise.race([
      loaded.then(() => true),
      new Promise((resolve) => window.setTimeout(() => resolve(false), 3e3))
    ]);
    if (!inTime) {
      console.warn("[QB_SUPPORT][settings] load is slow; starting with defaults");
      void loaded.then(() => {
        applySettings();
        refreshQuestionInfo();
      });
    }
    ensureUI();
    if (CHAT_ENABLED) {
      ensureChatUI();
      initAuth();
    } else {
      removeDisabledChatUI();
    }
    ensureThemeListener();
    applySettings();
    refreshQuestionInfo();
    startObservers();
    attachEventHandlers();
    if (CHAT_ENABLED) attachChatHandlers();
  }
  function removeDisabledChatUI() {
    document.getElementById(CHAT_ROOT_ID)?.remove();
    document.getElementById(CHAT_TOGGLE_ID)?.remove();
    document.getElementById(CHAT_TEMPLATE_ID)?.remove();
    document.body?.classList.remove(CHAT_DOCK_CLASS);
    document.body?.style.removeProperty("--qb-support-chat-dock-width");
    delete document.documentElement.dataset.qbChatLayout;
  }
  async function initFrame() {
    await loadSettings();
    ensureThemeListener();
    applySettings();
    refreshQuestionInfo();
    startObservers();
  }
  async function loadSettings() {
    const primary = getStorageArea(true);
    const fallback = getStorageArea(false);
    let stored = {};
    let storageLabel = "none";
    if (!primary && !fallback) {
      settings = normalizeSettings(void 0);
      return;
    }
    if (primary) {
      try {
        stored = await storageGet(primary, STORAGE_KEY);
        storageLabel = primary === webext.storage?.sync ? "sync" : "local";
      } catch (error) {
        console.warn("[QB_SUPPORT][settings] load failed", {
          storage: primary === webext.storage?.sync ? "sync" : "local",
          message: error instanceof Error ? error.message : String(error)
        });
      }
    }
    if ((!stored || typeof stored !== "object" || !(STORAGE_KEY in stored)) && fallback) {
      try {
        stored = await storageGet(fallback, STORAGE_KEY);
        storageLabel = fallback === webext.storage?.sync ? "sync" : "local";
      } catch (error) {
        console.warn("[QB_SUPPORT][settings] load fallback failed", {
          storage: fallback === webext.storage?.sync ? "sync" : "local",
          message: error instanceof Error ? error.message : String(error)
        });
      }
    }
    settings = normalizeSettings(stored?.[STORAGE_KEY]);
    console.log("[QB_SUPPORT][settings] loaded", {
      storage: storageLabel,
      apiKeyLength: settings.chatApiKey?.length ?? 0,
      apiKeyEnabled: settings.chatApiKeyEnabled
    });
  }
  async function saveSettings(next, options2) {
    settings = normalizeSettings(next);
    const area = getStorageArea(true);
    if (area) {
      try {
        await storageSet(area, { [STORAGE_KEY]: settings });
        console.log("[QB_SUPPORT][settings] saved", {
          storage: area === webext.storage?.sync ? "sync" : "local",
          apiKeyLength: settings.chatApiKey?.length ?? 0,
          apiKeyEnabled: settings.chatApiKeyEnabled
        });
      } catch (error) {
        console.warn("[QB_SUPPORT][settings] save failed", {
          storage: area === webext.storage?.sync ? "sync" : "local",
          message: error instanceof Error ? error.message : String(error)
        });
        const fallback = getStorageArea(false);
        if (fallback && fallback !== area) {
          try {
            await storageSet(fallback, { [STORAGE_KEY]: settings });
            console.log("[QB_SUPPORT][settings] saved fallback", {
              storage: fallback === webext.storage?.sync ? "sync" : "local",
              apiKeyLength: settings.chatApiKey?.length ?? 0,
              apiKeyEnabled: settings.chatApiKeyEnabled
            });
          } catch (fallbackError) {
            console.warn("[QB_SUPPORT][settings] save fallback failed", {
              storage: fallback === webext.storage?.sync ? "sync" : "local",
              message: fallbackError instanceof Error ? fallbackError.message : String(fallbackError)
            });
          }
        }
      }
    }
    applySettings();
    if (!options2?.skipRemote) {
      scheduleRemoteSettingsSync();
    }
  }
  function initAuth() {
    if (authInitialized || window !== window.top) return;
    authInitialized = true;
    ensureAuthNetworkListeners();
    void refreshAuthState(false);
  }
  function updateAuthUI() {
    if (!authStatusField || !authSignInButton || !authSignOutButton || !authMetaField) return;
    authStatusField.classList.remove("is-error");
    if (!authProfile) {
      authStatusField.textContent = "\u672A\u30ED\u30B0\u30A4\u30F3";
      authMetaField.textContent = "";
      authSignInButton.disabled = false;
      authSignInButton.style.display = "inline-flex";
      authSignOutButton.style.display = "none";
      return;
    }
    const name = authProfile.email || "Google\u30E6\u30FC\u30B6\u30FC";
    authStatusField.textContent = `\u30ED\u30B0\u30A4\u30F3\u4E2D: ${name}`;
    authMetaField.textContent = authProfile.email ?? "";
    authSignInButton.style.display = "none";
    authSignOutButton.style.display = "inline-flex";
  }
  function setAuthStatus(message, isError) {
    if (!authStatusField) return;
    authStatusField.textContent = message;
    authStatusField.classList.toggle("is-error", isError);
  }
  function setAuthSyncStatus(message, isError) {
    if (!authSyncField) return;
    authSyncField.textContent = message;
    authSyncField.classList.toggle("is-error", isError);
  }
  async function loadStoredAuthSession() {
    const area = getStorageArea(false);
    if (!area) return null;
    try {
      const stored = await storageGet(area, AUTH_STORAGE_KEY);
      const raw = stored?.[AUTH_STORAGE_KEY];
      if (!raw || typeof raw !== "object") return null;
      const token = typeof raw.token === "string" ? raw.token : "";
      const profile = raw.profile;
      const expiresAt = typeof raw.expiresAt === "number" ? raw.expiresAt : 0;
      if (!token || !profile?.uid || !profile.email || !expiresAt) return null;
      return {
        token,
        profile: {
          uid: profile.uid,
          email: profile.email,
          source: profile.source === "firebase" ? "firebase" : "google"
        },
        expiresAt
      };
    } catch (error) {
      console.warn("[QB_SUPPORT][auth-session] load failed", error);
      return null;
    }
  }
  async function saveStoredAuthSession(session) {
    const area = getStorageArea(false);
    if (!area) return;
    try {
      await storageSet(area, { [AUTH_STORAGE_KEY]: session });
    } catch (error) {
      console.warn("[QB_SUPPORT][auth-session] save failed", error);
    }
  }
  async function clearStoredAuthSession() {
    const area = getStorageArea(false);
    if (!area) return;
    try {
      await storageSet(area, { [AUTH_STORAGE_KEY]: null });
    } catch (error) {
      console.warn("[QB_SUPPORT][auth-session] clear failed", error);
    }
  }
  function waitAuth(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }
  async function fetchBackendAuthStart() {
    const url = resolveBackendAuthStartUrl();
    if (!url) throw new Error("\u30D0\u30C3\u30AF\u30A8\u30F3\u30C9URL\u304C\u672A\u8A2D\u5B9A\u3067\u3059\u3002\u7BA1\u7406\u8005\u306B\u9023\u7D61\u3057\u3066\u304F\u3060\u3055\u3044");
    const response = await fetch(url);
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`\u8A8D\u8A3C\u958B\u59CB\u306B\u5931\u6557\u3057\u307E\u3057\u305F: ${response.status} ${detail}`);
    }
    const data = await response.json();
    if (!data?.authUrl || !data?.state) {
      throw new Error("\u8A8D\u8A3C\u958B\u59CB\u306E\u30EC\u30B9\u30DD\u30F3\u30B9\u304C\u4E0D\u6B63\u3067\u3059\u3002");
    }
    return data;
  }
  async function pollBackendAuthSession(state) {
    const startedAt = Date.now();
    const url = resolveBackendAuthSessionUrl(state);
    if (!url) throw new Error("\u30D0\u30C3\u30AF\u30A8\u30F3\u30C9URL\u304C\u672A\u8A2D\u5B9A\u3067\u3059\u3002\u7BA1\u7406\u8005\u306B\u9023\u7D61\u3057\u3066\u304F\u3060\u3055\u3044");
    while (Date.now() - startedAt < AUTH_SESSION_TIMEOUT_MS) {
      const response = await fetch(url);
      if (response.status === 204) {
        await waitAuth(AUTH_SESSION_POLL_INTERVAL_MS);
        continue;
      }
      if (response.status === 404) {
        throw new Error("\u8A8D\u8A3C\u30BB\u30C3\u30B7\u30E7\u30F3\u304C\u898B\u3064\u304B\u308A\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u3082\u3046\u4E00\u5EA6\u304A\u8A66\u3057\u304F\u3060\u3055\u3044\u3002");
      }
      if (response.status === 410) {
        throw new Error("\u8A8D\u8A3C\u30BB\u30C3\u30B7\u30E7\u30F3\u306E\u6709\u52B9\u671F\u9650\u304C\u5207\u308C\u307E\u3057\u305F\u3002\u3082\u3046\u4E00\u5EA6\u304A\u8A66\u3057\u304F\u3060\u3055\u3044\u3002");
      }
      if (!response.ok) {
        const detail = await response.text();
        throw new Error(`\u8A8D\u8A3C\u30BB\u30C3\u30B7\u30E7\u30F3\u53D6\u5F97\u306B\u5931\u6557\u3057\u307E\u3057\u305F: ${response.status} ${detail}`);
      }
      const data = await response.json();
      if (!data?.token || !data?.profile?.uid) {
        throw new Error("\u8A8D\u8A3C\u30BB\u30C3\u30B7\u30E7\u30F3\u306E\u5185\u5BB9\u304C\u4E0D\u6B63\u3067\u3059\u3002");
      }
      return data;
    }
    throw new Error("\u30ED\u30B0\u30A4\u30F3\u304C\u5B8C\u4E86\u3057\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u3082\u3046\u4E00\u5EA6\u304A\u8A66\u3057\u304F\u3060\u3055\u3044\u3002");
  }
  async function requestBackendAuthSession() {
    const start2 = await fetchBackendAuthStart();
    const popup = window.open(start2.authUrl, "_blank", "noopener,noreferrer");
    if (!popup) {
      console.warn("[QB_SUPPORT][auth-ui] popup blocked", { authUrl: start2.authUrl });
      setAuthStatus(
        "\u30DD\u30C3\u30D7\u30A2\u30C3\u30D7\u304C\u30D6\u30ED\u30C3\u30AF\u3055\u308C\u307E\u3057\u305F\u3002\u30ED\u30B0\u30A4\u30F3URL\u3092\u65B0\u898F\u30BF\u30D6\u3067\u958B\u3044\u3066\u304F\u3060\u3055\u3044\u3002",
        true
      );
      console.log("[QB_SUPPORT][auth-ui] login url", start2.authUrl);
    } else {
      setAuthStatus("\u30D6\u30E9\u30A6\u30B6\u3067\u30ED\u30B0\u30A4\u30F3\u3092\u5B8C\u4E86\u3057\u3066\u304F\u3060\u3055\u3044", false);
    }
    const session = await pollBackendAuthSession(start2.state);
    const expiresAt = typeof session.expiresAt === "number" ? session.expiresAt : Date.now() + AUTH_SESSION_FALLBACK_MS;
    return { token: session.token, profile: session.profile, expiresAt };
  }
  async function fetchBackendAuthProfile(token) {
    const baseUrl = resolveBackendBaseUrl();
    if (!baseUrl) throw new Error("\u30D0\u30C3\u30AF\u30A8\u30F3\u30C9URL\u304C\u672A\u8A2D\u5B9A\u3067\u3059\u3002\u7BA1\u7406\u8005\u306B\u9023\u7D61\u3057\u3066\u304F\u3060\u3055\u3044");
    const url = new URL(baseUrl);
    url.pathname = url.pathname.replace(/\/+$/, "") + "/auth/me";
    const response = await fetch(url.toString(), {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`\u8A8D\u8A3C\u306B\u5931\u6557\u3057\u307E\u3057\u305F: ${response.status} ${detail}`);
    }
    const data = await response.json();
    return data;
  }
  function applyAuthSession(session) {
    authAccessToken = session.token;
    authProfile = session.profile;
    updateAuthUI();
    applyChatSettings();
  }
  async function restoreAuthSession() {
    const stored = await loadStoredAuthSession();
    if (!stored) return null;
    if (stored.expiresAt <= Date.now()) {
      await clearStoredAuthSession();
      return null;
    }
    try {
      const profile = await fetchBackendAuthProfile(stored.token);
      return {
        token: stored.token,
        profile,
        expiresAt: stored.expiresAt
      };
    } catch (error) {
      await clearStoredAuthSession();
      return null;
    }
  }
  async function ensureAuthAccessToken(interactive) {
    if (authAccessToken) return authAccessToken;
    const restored = await restoreAuthSession();
    if (restored) {
      applyAuthSession(restored);
      return restored.token;
    }
    if (!interactive) {
      throw new Error("\u30ED\u30B0\u30A4\u30F3\u304C\u5FC5\u8981\u3067\u3059\u3002");
    }
    const session = await requestBackendAuthSession();
    await saveStoredAuthSession(session);
    applyAuthSession(session);
    return session.token;
  }
  async function refreshAuthState(interactive) {
    try {
      const session = interactive ? await requestBackendAuthSession() : await restoreAuthSession();
      if (!session) {
        if (!interactive) {
          authAccessToken = null;
          authProfile = null;
          updateAuthUI();
          setAuthSyncStatus("\u672A\u30ED\u30B0\u30A4\u30F3", false);
          return;
        }
        throw new Error("\u30ED\u30B0\u30A4\u30F3\u304C\u5FC5\u8981\u3067\u3059\u3002");
      }
      await saveStoredAuthSession(session);
      applyAuthSession(session);
      if (remoteSettingsLoadedFor !== session.profile.uid) {
        remoteSettingsLoadedFor = session.profile.uid;
        void syncSettingsFromRemote();
      } else {
        setAuthSyncStatus("\u540C\u671F\u6E08\u307F", false);
      }
    } catch (error) {
      if (!interactive) {
        authAccessToken = null;
        authProfile = null;
        updateAuthUI();
        setAuthSyncStatus("\u672A\u30ED\u30B0\u30A4\u30F3", false);
        return;
      }
      throw error;
    }
  }
  async function handleAuthSignIn() {
    const button = authSignInButton;
    if (button) button.disabled = true;
    setAuthStatus("\u30ED\u30B0\u30A4\u30F3\u4E2D...", false);
    console.log("[QB_SUPPORT][auth] ORIGIN", location.origin);
    console.log("[QB_SUPPORT][auth] HREF", location.href);
    console.log("[QB_SUPPORT][auth] EXT_ID", webext.runtime?.id ?? null);
    try {
      await refreshAuthState(true);
      setAuthStatus("\u30ED\u30B0\u30A4\u30F3\u5B8C\u4E86", false);
      console.log("[QB_SUPPORT][auth] sign-in success");
    } catch (error) {
      console.log("[QB_SUPPORT][auth] AUTH_ERR_RAW", error);
      const err = error;
      console.log("[QB_SUPPORT][auth] AUTH_ERR_MSG", err?.message);
      console.log("[QB_SUPPORT][auth] AUTH_ERR_STACK", err?.stack);
      const detail = err?.message ? err.message : String(error);
      setAuthStatus(`\u30ED\u30B0\u30A4\u30F3\u5931\u6557: ${detail}`, true);
      throw error;
    } finally {
      if (button) button.disabled = false;
    }
  }
  async function handleAuthSignOut() {
    const button = authSignOutButton;
    if (button) button.disabled = true;
    try {
      authAccessToken = null;
      authProfile = null;
      remoteSettingsLoadedFor = null;
      await clearStoredAuthSession();
      setAuthStatus("\u30ED\u30B0\u30A2\u30A6\u30C8\u3057\u307E\u3057\u305F", false);
      updateAuthUI();
      applyChatSettings();
    } catch (error) {
      console.warn("[QB_SUPPORT][auth]", error);
      setAuthStatus(`\u30ED\u30B0\u30A2\u30A6\u30C8\u5931\u6557: ${String(error)}`, true);
    } finally {
      if (button) button.disabled = false;
    }
  }
  function scheduleRemoteSettingsSync() {
    if (!authProfile || window !== window.top) return;
    if (!navigator.onLine) {
      authSyncPending = true;
      setAuthSyncStatus("\u30AA\u30D5\u30E9\u30A4\u30F3: \u540C\u671F\u4FDD\u7559", false);
      return;
    }
    if (authSyncTimer) window.clearTimeout(authSyncTimer);
    authSyncTimer = window.setTimeout(() => {
      void syncSettingsToRemote();
    }, 700);
  }
  async function syncSettingsFromRemote() {
    setAuthSyncStatus("\u540C\u671F\u4E2D...", false);
    try {
      const remoteSettings = await fetchRemoteSettings();
      console.log("[QB_SUPPORT][auth-sync] pull", {
        hasSettings: Boolean(remoteSettings),
        apiKeyLength: remoteSettings && typeof remoteSettings.chatApiKey === "string" ? remoteSettings.chatApiKey.length : 0
      });
      if (remoteSettings) {
        const merged = normalizeSettings({
          ...settings,
          ...remoteSettings,
          chatApiKey: settings.chatApiKey || remoteSettings.chatApiKey || "",
          chatOpen: settings.chatOpen
        });
        await saveSettings(merged, { skipRemote: true });
      } else {
        await syncSettingsToRemote();
      }
      setAuthSyncStatus("\u540C\u671F\u5B8C\u4E86", false);
    } catch (error) {
      console.warn("[QB_SUPPORT][auth-sync]", error);
      if (isOfflineSyncError(error)) {
        authRemoteFetchPending = true;
        setAuthSyncStatus("\u30AA\u30D5\u30E9\u30A4\u30F3: \u540C\u671F\u4FDD\u7559", false);
        return;
      }
      setAuthSyncStatus(`\u540C\u671F\u30A8\u30E9\u30FC: ${String(error)}`, true);
    }
  }
  async function fetchRemoteSettings() {
    if (!authProfile) return null;
    const token = await ensureAuthAccessToken(false);
    const url = resolveBackendSettingsUrl();
    if (!url) throw new Error("\u30D0\u30C3\u30AF\u30A8\u30F3\u30C9URL\u304C\u672A\u8A2D\u5B9A\u3067\u3059\u3002\u7BA1\u7406\u8005\u306B\u9023\u7D61\u3057\u3066\u304F\u3060\u3055\u3044");
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });
    if (!response.ok) {
      const detail = await response.text();
      throw new Error(`\u8A2D\u5B9A\u53D6\u5F97\u306B\u5931\u6557\u3057\u307E\u3057\u305F: ${response.status} ${detail}`);
    }
    const data = await response.json();
    if (!data?.settings || typeof data.settings !== "object") return null;
    return data.settings;
  }
  function buildRemoteSettingsPayload(current2) {
    const { chatOpen, chatApiKey, ...rest } = current2;
    return rest;
  }
  async function syncSettingsToRemote() {
    if (!authProfile) return;
    if (authSyncInFlight) {
      authSyncPending = true;
      return;
    }
    if (!navigator.onLine) {
      authSyncPending = true;
      setAuthSyncStatus("\u30AA\u30D5\u30E9\u30A4\u30F3: \u540C\u671F\u4FDD\u7559", false);
      return;
    }
    authSyncInFlight = true;
    setAuthSyncStatus("\u540C\u671F\u4E2D...", false);
    try {
      console.log("[QB_SUPPORT][auth-sync] push", {
        apiKeyLength: settings.chatApiKey?.length ?? 0,
        apiKeyEnabled: settings.chatApiKeyEnabled
      });
      const token = await ensureAuthAccessToken(false);
      const url = resolveBackendSettingsUrl();
      if (!url) throw new Error("\u30D0\u30C3\u30AF\u30A8\u30F3\u30C9URL\u304C\u672A\u8A2D\u5B9A\u3067\u3059\u3002\u7BA1\u7406\u8005\u306B\u9023\u7D61\u3057\u3066\u304F\u3060\u3055\u3044");
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          settings: buildRemoteSettingsPayload(settings),
          schemaVersion: FIREBASE_SETTINGS_VERSION,
          updatedAt: Date.now()
        })
      });
      if (!response.ok) {
        const detail = await response.text();
        throw new Error(`\u8A2D\u5B9A\u4FDD\u5B58\u306B\u5931\u6557\u3057\u307E\u3057\u305F: ${response.status} ${detail}`);
      }
      setAuthSyncStatus("\u540C\u671F\u5B8C\u4E86", false);
    } catch (error) {
      console.warn("[QB_SUPPORT][auth-sync]", error);
      if (isOfflineSyncError(error)) {
        authSyncPending = true;
        setAuthSyncStatus("\u30AA\u30D5\u30E9\u30A4\u30F3: \u540C\u671F\u4FDD\u7559", false);
        return;
      }
      setAuthSyncStatus(`\u540C\u671F\u30A8\u30E9\u30FC: ${String(error)}`, true);
    } finally {
      authSyncInFlight = false;
      if (authSyncPending) {
        authSyncPending = false;
        void syncSettingsToRemote();
      }
    }
  }
  function ensureAuthNetworkListeners() {
    if (authNetworkBound) return;
    authNetworkBound = true;
    window.addEventListener("online", () => {
      if (!authProfile) return;
      if (authRemoteFetchPending) {
        authRemoteFetchPending = false;
        void syncSettingsFromRemote();
        return;
      }
      if (authSyncPending) {
        authSyncPending = false;
        void syncSettingsToRemote();
      }
    });
    window.addEventListener("offline", () => {
      if (!authProfile) return;
      setAuthSyncStatus("\u30AA\u30D5\u30E9\u30A4\u30F3: \u540C\u671F\u4FDD\u7559", false);
    });
  }
  function isOfflineSyncError(error) {
    if (!navigator.onLine) return true;
    const message = String(error ?? "");
    return message.includes("client is offline") || message.includes("offline") || message.includes("unavailable");
  }
  function ensureUI() {
    if (document.getElementById(ROOT_ID)) {
      root = document.getElementById(ROOT_ID);
      panel = root.querySelector(".qb-support-panel");
      const existingLauncher = root.querySelector(".qb-support-launcher");
      if (existingLauncher) {
        existingLauncher.remove();
      }
      launcher = null;
      return;
    }
    root = document.createElement("div");
    root.id = ROOT_ID;
    panel = document.createElement("div");
    panel.className = "qb-support-panel";
    const header = document.createElement("div");
    header.className = "qb-support-header";
    const title = document.createElement("div");
    title.className = "qb-support-title";
    title.textContent = "QB Support Settings";
    const subtitle = document.createElement("div");
    subtitle.className = "qb-support-subtitle";
    subtitle.textContent = "\u30B7\u30E7\u30FC\u30C8\u30AB\u30C3\u30C8 & \u30B5\u30A4\u30C9\u30D0\u30FC";
    const titleWrap = document.createElement("div");
    titleWrap.appendChild(title);
    titleWrap.appendChild(subtitle);
    header.appendChild(titleWrap);
    const settingsSection = document.createElement("div");
    settingsSection.className = "qb-support-section";
    settingsSection.appendChild(makeSectionTitle("\u8868\u793A"));
    displaySectionEl = settingsSection;
    setSectionCollapsed(settingsSection, true);
    shortcutsToggle = document.createElement("input");
    shortcutsToggle.type = "checkbox";
    shortcutsToggle.className = "qb-support-toggle-input";
    shortcutsToggle.addEventListener("change", () => {
      void saveSettings({
        ...settings,
        shortcutsEnabled: shortcutsToggle?.checked ?? true
      });
    });
    const shortcutsLabel = document.createElement("label");
    shortcutsLabel.className = "qb-support-toggle";
    shortcutsLabel.appendChild(shortcutsToggle);
    shortcutsLabel.appendChild(makeSpan("\u30B7\u30E7\u30FC\u30C8\u30AB\u30C3\u30C8\u6709\u52B9"));
    debugToggle = document.createElement("input");
    debugToggle.type = "checkbox";
    debugToggle.className = "qb-support-toggle-input";
    debugToggle.addEventListener("change", () => {
      void saveSettings({
        ...settings,
        debugEnabled: debugToggle?.checked ?? false
      });
    });
    const searchSwitch = createSwitch("\u691C\u7D22\u30D0\u30FC\u8868\u793A", settings.searchVisible, (checked) => {
      void saveSettings({
        ...settings,
        searchVisible: checked
      });
    });
    searchToggle = searchSwitch.input;
    const searchLabel = searchSwitch.label;
    const noteSwitch = createSwitch("\u30CE\u30FC\u30C8\u8868\u793A", settings.noteVisible, (checked) => {
      void saveSettings({
        ...settings,
        noteVisible: checked
      });
    });
    noteToggle = noteSwitch.input;
    const noteLabel = noteSwitch.label;
    pageAccentToggle = document.createElement("input");
    pageAccentToggle.type = "checkbox";
    pageAccentToggle.className = "qb-support-toggle-input";
    pageAccentToggle.addEventListener("change", () => {
      void saveSettings({
        ...settings,
        pageAccentEnabled: pageAccentToggle?.checked ?? false
      });
    });
    const pageAccentLabel = document.createElement("label");
    pageAccentLabel.className = "qb-support-toggle";
    pageAccentLabel.appendChild(pageAccentToggle);
    pageAccentLabel.appendChild(makeSpan("\u30DA\u30FC\u30B8\u306B\u7DD1\u30A2\u30AF\u30BB\u30F3\u30C8"));
    const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
    const isDark = settings.themePreference === "dark" || settings.themePreference === "system" && prefersDark;
    const themeSwitch = createSwitch("\u30C0\u30FC\u30AF\u30E2\u30FC\u30C9", isDark, (checked) => {
      const nextTheme = checked ? "dark" : "light";
      void saveSettings({
        ...settings,
        themePreference: nextTheme
      });
    });
    themeToggle = themeSwitch.input;
    const themeLabel = themeSwitch.label;
    const shortcutSection = document.createElement("div");
    shortcutSection.className = "qb-support-section";
    shortcutSection.appendChild(makeSectionTitle("\u30B7\u30E7\u30FC\u30C8\u30AB\u30C3\u30C8"));
    shortcutSectionEl = shortcutSection;
    setSectionCollapsed(shortcutSection, true);
    const modifierLabelFromKey = (rawKey) => {
      const lower = rawKey.toLowerCase();
      if (lower === "control") return "Ctrl";
      if (lower === "alt") return "Alt";
      if (lower === "shift") return "Shift";
      if (lower === "meta") return "Meta";
      return "";
    };
    const buildKeyField = (labelText) => {
      const input = document.createElement("input");
      input.type = "text";
      input.className = "qb-support-input";
      input.placeholder = "\u4F8B: A / Ctrl+A";
      input.addEventListener("keydown", (event) => {
        if (event.key === "Tab") return;
        if (event.key === "Backspace" || event.key === "Delete") {
          input.value = "";
          return;
        }
        event.preventDefault();
        const shortcut = shortcutFromEvent(event);
        if (shortcut) {
          input.value = shortcut;
          return;
        }
        const fallback = modifierLabelFromKey(event.key);
        if (fallback) input.value = fallback;
      });
      const label2 = document.createElement("label");
      label2.className = "qb-support-field";
      label2.appendChild(makeSpan(labelText));
      label2.appendChild(input);
      return { label: label2, input };
    };
    const buildShortcutField = (labelText, placeholder = "\u4F8B: Ctrl+S") => {
      const input = document.createElement("input");
      input.type = "text";
      input.className = "qb-support-input";
      input.placeholder = placeholder;
      input.addEventListener("keydown", (event) => {
        if (event.key === "Tab") return;
        if (event.key === "Backspace" || event.key === "Delete") {
          input.value = "";
          return;
        }
        event.preventDefault();
        const shortcut = shortcutFromEvent(event);
        if (shortcut) {
          input.value = shortcut;
          return;
        }
        const fallback = modifierLabelFromKey(event.key);
        if (fallback) input.value = fallback;
      });
      const label2 = document.createElement("label");
      label2.className = "qb-support-field";
      label2.appendChild(makeSpan(labelText));
      label2.appendChild(input);
      return { label: label2, input };
    };
    const navPrevField = buildKeyField("\u524D\u3078");
    const navNextField = buildKeyField("\u6B21\u3078");
    const revealField = buildShortcutField("\u89E3\u7B54", "\u4F8B: Ctrl+S");
    const copyField = buildShortcutField("\u554F\u984C\u3068\u89E3\u8AAC\u3092\u30B3\u30D4\u30FC", "\u4F8B: Y");
    navPrevInput = navPrevField.input;
    navNextInput = navNextField.input;
    revealInput = revealField.input;
    copyInput = copyField.input;
    const optionsWrap = document.createElement("div");
    optionsWrap.className = "qb-support-options";
    optionInputs = [];
    DEFAULT_OPTION_KEYS.forEach((label2) => {
      const field = buildKeyField(label2);
      optionInputs.push(field.input);
      optionsWrap.appendChild(field.label);
    });
    const toggleShortcutLabel = document.createElement("label");
    toggleShortcutLabel.className = "qb-support-toggle";
    toggleShortcutLabel.appendChild(shortcutsToggle);
    toggleShortcutLabel.appendChild(makeSpan("\u30B7\u30E7\u30FC\u30C8\u30AB\u30C3\u30C8\u6709\u52B9"));
    statusField = document.createElement("div");
    statusField.className = "qb-support-status";
    settingsSection.appendChild(searchLabel);
    settingsSection.appendChild(noteLabel);
    settingsSection.appendChild(pageAccentLabel);
    settingsSection.appendChild(themeLabel);
    settingsSection.appendChild(statusField);
    shortcutSection.appendChild(toggleShortcutLabel);
    shortcutSection.appendChild(navPrevField.label);
    shortcutSection.appendChild(navNextField.label);
    shortcutSection.appendChild(revealField.label);
    shortcutSection.appendChild(copyField.label);
    shortcutSection.appendChild(optionsWrap);
    const templateSection = document.createElement("div");
    templateSection.className = "qb-support-section";
    templateSection.appendChild(makeSectionTitle("\u30C1\u30E3\u30C3\u30C8\u30C6\u30F3\u30D7\u30EC"));
    templateSectionEl = templateSection;
    setSectionCollapsed(templateSection, true);
    const templateControls = document.createElement("div");
    templateControls.className = "qb-support-template-controls";
    templateCountLabel = document.createElement("span");
    templateCountLabel.className = "qb-support-template-count";
    templateAddButton = document.createElement("button");
    templateAddButton.type = "button";
    templateAddButton.className = "qb-support-template-control";
    templateAddButton.textContent = "\u8FFD\u52A0";
    applyButtonVariant(templateAddButton, "primary");
    templateAddButton.addEventListener("click", () => {
      updateTemplateCount(settings.chatTemplateCount + 1);
    });
    templateRemoveButton = document.createElement("button");
    templateRemoveButton.type = "button";
    templateRemoveButton.className = "qb-support-template-control";
    templateRemoveButton.textContent = "\u524A\u9664";
    applyButtonVariant(templateRemoveButton, "ghost");
    templateRemoveButton.addEventListener("click", () => {
      updateTemplateCount(settings.chatTemplateCount - 1);
    });
    templateControls.appendChild(templateCountLabel);
    templateControls.appendChild(templateAddButton);
    templateControls.appendChild(templateRemoveButton);
    templateSection.appendChild(templateControls);
    const templateList = document.createElement("div");
    templateList.className = "qb-support-template-list";
    chatTemplateRows = [];
    const buildTemplateField = (labelText, input) => {
      const label2 = document.createElement("label");
      label2.className = "qb-support-field qb-support-template-field";
      label2.appendChild(makeSpan(labelText));
      label2.appendChild(input);
      return label2;
    };
    for (let i = 0; i < 5; i += 1) {
      const row = document.createElement("div");
      row.className = "qb-support-template-row";
      const headerRow = document.createElement("div");
      headerRow.className = "qb-support-template-header";
      const titleEl = document.createElement("div");
      titleEl.className = "qb-support-template-title";
      titleEl.textContent = `\u30C6\u30F3\u30D7\u30EC${i + 1}`;
      const enabledInput = document.createElement("input");
      enabledInput.type = "checkbox";
      enabledInput.className = "qb-support-toggle-input";
      const enabledLabel = document.createElement("label");
      enabledLabel.className = "qb-support-toggle";
      enabledLabel.appendChild(enabledInput);
      enabledLabel.appendChild(makeSpan("\u6709\u52B9"));
      headerRow.appendChild(titleEl);
      headerRow.appendChild(enabledLabel);
      const labelInput = document.createElement("input");
      labelInput.type = "text";
      labelInput.className = "qb-support-input qb-support-template-label";
      labelInput.placeholder = "\u30DC\u30BF\u30F3\u540D";
      const shortcutInput = document.createElement("input");
      shortcutInput.type = "text";
      shortcutInput.className = "qb-support-input qb-support-template-shortcut";
      shortcutInput.placeholder = "\u4F8B: Ctrl+Z";
      shortcutInput.addEventListener("keydown", (event) => {
        if (event.key === "Tab") return;
        if (event.key === "Backspace" || event.key === "Delete") {
          shortcutInput.value = "";
          return;
        }
        event.preventDefault();
        const shortcut = shortcutFromEvent(event);
        if (shortcut) {
          shortcutInput.value = shortcut;
          return;
        }
        const fallback = modifierLabelFromKey(event.key);
        if (fallback) shortcutInput.value = fallback;
      });
      const promptInput = document.createElement("textarea");
      promptInput.className = "qb-support-template-prompt";
      promptInput.rows = 3;
      promptInput.placeholder = "\u30D7\u30ED\u30F3\u30D7\u30C8";
      const fields = document.createElement("div");
      fields.className = "qb-support-template-fields";
      fields.appendChild(buildTemplateField("\u30DC\u30BF\u30F3\u540D", labelInput));
      fields.appendChild(buildTemplateField("\u30B7\u30E7\u30FC\u30C8\u30AB\u30C3\u30C8", shortcutInput));
      fields.appendChild(buildTemplateField("\u30D7\u30ED\u30F3\u30D7\u30C8", promptInput));
      row.appendChild(headerRow);
      row.appendChild(fields);
      templateList.appendChild(row);
      chatTemplateRows.push({
        container: row,
        enabled: enabledInput,
        label: labelInput,
        shortcut: shortcutInput,
        prompt: promptInput
      });
    }
    templateSection.appendChild(templateList);
    const explanationSection = document.createElement("div");
    explanationSection.className = "qb-support-section";
    explanationSection.appendChild(makeSectionTitle("\u30D7\u30ED\u30F3\u30D7\u30C8"));
    explanationSectionEl = explanationSection;
    setSectionCollapsed(explanationSection, true);
    const commonPromptLabel = document.createElement("label");
    commonPromptLabel.className = "qb-support-field qb-support-template-field";
    commonPromptLabel.appendChild(makeSpan("\u5171\u901A\u30D7\u30ED\u30F3\u30D7\u30C8"));
    commonPromptInput = document.createElement("textarea");
    commonPromptInput.className = "qb-support-template-prompt qb-support-common-prompt";
    commonPromptInput.rows = 3;
    commonPromptInput.placeholder = "\u5168\u3066\u306E\u4F1A\u8A71\u306B\u4ED8\u4E0E\u3059\u308B\u5171\u901A\u30D7\u30ED\u30F3\u30D7\u30C8";
    commonPromptLabel.appendChild(commonPromptInput);
    explanationLevelSelect = createOverlaySelect(
      Object.entries(EXPLANATION_LEVEL_LABELS).map(([value, label2]) => ({
        value,
        label: label2
      })),
      "qb-support-explanation-level"
    );
    const explanationSelectLabel = document.createElement("label");
    explanationSelectLabel.className = "qb-support-field";
    explanationSelectLabel.appendChild(makeSpan("\u30EC\u30D9\u30EB"));
    explanationSelectLabel.appendChild(explanationLevelSelect);
    const buildExplanationPromptField = (labelText, key) => {
      const textarea = document.createElement("textarea");
      textarea.className = "qb-support-template-prompt qb-support-explanation-prompt";
      textarea.rows = 3;
      textarea.placeholder = "\u30D7\u30ED\u30F3\u30D7\u30C8";
      explanationPromptInputs[key] = textarea;
      const label2 = document.createElement("label");
      label2.className = "qb-support-field qb-support-template-field";
      label2.appendChild(makeSpan(labelText));
      label2.appendChild(textarea);
      return label2;
    };
    const promptWrap = document.createElement("div");
    promptWrap.className = "qb-support-template-fields qb-support-explanation-prompts";
    promptWrap.appendChild(
      buildExplanationPromptField("\u9AD8\u6821\u751F\u3067\u3082\u308F\u304B\u308B", "highschool")
    );
    promptWrap.appendChild(buildExplanationPromptField("\u533B\u5B66\u90E8\u4F4E\u5B66\u5E74", "med-junior"));
    promptWrap.appendChild(
      buildExplanationPromptField("\u533B\u5B66\u90E8\u9AD8\u5B66\u5E74\u301C\u7814\u4FEE\u533B", "med-senior")
    );
    explanationSection.appendChild(commonPromptLabel);
    explanationSection.appendChild(explanationSelectLabel);
    explanationSection.appendChild(promptWrap);
    const authSection = document.createElement("div");
    authSection.className = "qb-support-section";
    authSection.appendChild(makeSectionTitle("\u8A8D\u8A3C"));
    authSectionEl = authSection;
    setSectionCollapsed(authSection, false);
    authStatusField = document.createElement("div");
    authStatusField.className = "qb-support-auth-status";
    authStatusField.textContent = "\u672A\u30ED\u30B0\u30A4\u30F3";
    authMetaField = document.createElement("div");
    authMetaField.className = "qb-support-auth-meta";
    authSyncField = document.createElement("div");
    authSyncField.className = "qb-support-auth-sync";
    authSyncField.textContent = "\u672A\u30ED\u30B0\u30A4\u30F3";
    authSignInButton = document.createElement("button");
    authSignInButton.type = "button";
    authSignInButton.className = "qb-support-save qb-support-auth-button";
    applyButtonVariant(authSignInButton, "primary");
    authSignInButton.textContent = "Google\u3067\u30ED\u30B0\u30A4\u30F3";
    authSignInButton.addEventListener("click", () => {
      void handleAuthSignIn();
    });
    authSignOutButton = document.createElement("button");
    authSignOutButton.type = "button";
    authSignOutButton.className = "qb-support-save qb-support-auth-button qb-support-auth-signout";
    applyButtonVariant(authSignOutButton, "danger");
    authSignOutButton.textContent = "\u30ED\u30B0\u30A2\u30A6\u30C8";
    authSignOutButton.style.display = "none";
    authSignOutButton.addEventListener("click", () => {
      void handleAuthSignOut();
    });
    const authActions = document.createElement("div");
    authActions.className = "qb-support-auth-actions";
    authActions.appendChild(authSignInButton);
    authActions.appendChild(authSignOutButton);
    authSection.appendChild(authStatusField);
    authSection.appendChild(authMetaField);
    authSection.appendChild(authSyncField);
    authSection.appendChild(authActions);
    panel.appendChild(header);
    panel.appendChild(settingsSection);
    panel.appendChild(shortcutSection);
    panel.appendChild(templateSection);
    panel.appendChild(explanationSection);
    panel.appendChild(authSection);
    root.appendChild(panel);
    document.body.appendChild(root);
  }
  function ensureChatUI() {
    if (!CHAT_ENABLED) return;
    if (document.getElementById(CHAT_ROOT_ID)) {
      chatRoot = document.getElementById(CHAT_ROOT_ID);
      chatPanel = chatRoot.querySelector(".qb-support-chat-panel");
      chatMessagesEl = chatRoot.querySelector(
        ".qb-support-chat-messages"
      );
      chatInput = chatRoot.querySelector(
        ".qb-support-chat-textarea"
      );
      chatSendButton = chatRoot.querySelector(
        ".qb-support-chat-send"
      );
      chatStatusField = chatRoot.querySelector(
        ".qb-support-chat-status"
      );
      chatApiInput = chatRoot.querySelector(
        ".qb-support-chat-api-key"
      );
      if (!chatApiInput) {
        chatApiInput = chatRoot.querySelector(
          ".qb-support-chat-api input"
        );
      }
      chatApiKeyToggle = chatRoot.querySelector(
        ".qb-support-chat-api-key-toggle"
      );
      chatApiKeyVisibilityButton = chatRoot.querySelector(
        ".qb-support-chat-api-visibility"
      );
      chatApiKeyStatus = chatRoot.querySelector(
        ".qb-support-chat-api-key-status"
      );
      const modelNode = chatRoot.querySelector(".qb-support-chat-model");
      chatModelInput = modelNode instanceof HTMLSelectElement ? modelNode : null;
      const headerModelNode = chatRoot.querySelector(".qb-support-chat-model-inline");
      chatHeaderModelSelect = headerModelNode instanceof HTMLSelectElement ? headerModelNode : null;
      const headerNode = chatRoot.querySelector(".qb-support-chat-header");
      if (headerNode instanceof HTMLDivElement) {
        let titleWrap2 = headerNode.querySelector(".qb-support-chat-title-wrap");
        if (!(titleWrap2 instanceof HTMLDivElement)) {
          const legacyTitle = headerNode.querySelector(".qb-support-chat-title");
          const wrap = document.createElement("div");
          wrap.className = "qb-support-chat-title-wrap";
          if (legacyTitle) {
            wrap.appendChild(legacyTitle);
          }
          headerNode.insertBefore(wrap, headerNode.firstChild);
          titleWrap2 = wrap;
        }
        if (titleWrap2 instanceof HTMLDivElement && !chatHeaderModelSelect) {
          chatHeaderModelSelect = createOverlaySelect(
            BACKEND_ALLOWED_MODELS.map((model) => ({ value: model, label: model })),
            "qb-support-chat-model-inline"
          );
          chatHeaderModelSelect.value = settings.chatModel;
          chatHeaderModelSelect.setAttribute("aria-label", "\u30E2\u30C7\u30EB\u9078\u629E");
          titleWrap2.appendChild(chatHeaderModelSelect);
        }
      }
      chatSettingsPanel = chatRoot.querySelector(
        ".qb-support-chat-settings"
      );
      chatSettingsButton = chatRoot.querySelector(
        ".qb-support-chat-settings-btn"
      );
      if (chatApiInput) {
        chatApiInput.classList.add("qb-support-chat-api-key");
        if (chatApiInput.dataset.handlers !== "true") {
          chatApiInput.dataset.handlers = "true";
          chatApiInput.addEventListener("input", () => {
            updateChatApiKeyStatus();
            if (chatApiKeyVisibilityButton) {
              chatApiKeyVisibilityButton.disabled = !chatApiInput?.value.trim();
            }
          });
        }
      }
      const apiSaveButton = chatRoot.querySelector(".qb-support-chat-api-save");
      if (apiSaveButton instanceof HTMLButtonElement) {
        apiSaveButton.remove();
      }
      const modelSaveButton = chatRoot.querySelector(".qb-support-chat-model-save");
      if (modelSaveButton instanceof HTMLButtonElement) {
        modelSaveButton.remove();
      }
      const apiSection2 = chatRoot.querySelector(".qb-support-chat-api");
      if (apiSection2) {
        let apiKeyRow2 = apiSection2.querySelector(
          ".qb-support-chat-api-row"
        );
        if (!apiKeyRow2) {
          apiKeyRow2 = document.createElement("div");
          apiKeyRow2.className = "qb-support-chat-api-row";
          if (chatApiInput && chatApiInput.parentElement === apiSection2) {
            apiSection2.insertBefore(apiKeyRow2, chatApiInput);
            apiKeyRow2.appendChild(chatApiInput);
          } else {
            apiSection2.appendChild(apiKeyRow2);
            if (chatApiInput) apiKeyRow2.appendChild(chatApiInput);
          }
        }
        if (!chatApiKeyVisibilityButton) {
          chatApiKeyVisibilityButton = document.createElement("button");
          chatApiKeyVisibilityButton.type = "button";
          chatApiKeyVisibilityButton.className = "qb-support-chat-api-visibility";
          chatApiKeyVisibilityButton.textContent = "\u8868\u793A";
        }
        if (chatApiKeyVisibilityButton) {
          applyButtonVariant(chatApiKeyVisibilityButton, "ghost");
        }
        if (apiKeyRow2 && chatApiKeyVisibilityButton && !apiKeyRow2.contains(chatApiKeyVisibilityButton)) {
          apiKeyRow2.appendChild(chatApiKeyVisibilityButton);
        }
        if (chatApiKeyVisibilityButton && chatApiKeyVisibilityButton.dataset.handlers !== "true") {
          chatApiKeyVisibilityButton.dataset.handlers = "true";
          chatApiKeyVisibilityButton.addEventListener("click", () => {
            chatApiKeyVisible = !chatApiKeyVisible;
            if (chatApiInput) {
              chatApiInput.type = chatApiKeyVisible ? "text" : "password";
            }
            if (chatApiKeyVisibilityButton) {
              chatApiKeyVisibilityButton.textContent = chatApiKeyVisible ? "\u975E\u8868\u793A" : "\u8868\u793A";
            }
          });
        }
        if (!chatApiKeyStatus) {
          chatApiKeyStatus = document.createElement("div");
          chatApiKeyStatus.className = "qb-support-chat-api-key-status";
        }
        if (chatApiKeyStatus && !apiSection2.contains(chatApiKeyStatus)) {
          apiSection2.appendChild(chatApiKeyStatus);
        }
        if (!chatApiKeyToggle) {
          const apiKeyToggleLabel2 = document.createElement("label");
          apiKeyToggleLabel2.className = "qb-support-toggle qb-support-chat-api-toggle";
          chatApiKeyToggle = document.createElement("input");
          chatApiKeyToggle.type = "checkbox";
          chatApiKeyToggle.className = "qb-support-toggle-input qb-support-chat-api-key-toggle";
          apiKeyToggleLabel2.appendChild(chatApiKeyToggle);
          apiKeyToggleLabel2.appendChild(makeSpan("\u5229\u7528\u67A0\u306B\u9054\u3057\u305F\u3089\u4FDD\u5B58\u6E08\u307FAPI\u30AD\u30FC\u3092\u4F7F\u7528"));
          apiSection2.appendChild(apiKeyToggleLabel2);
        }
        if (chatApiKeyToggle && chatApiKeyToggle.dataset.handlers !== "true") {
          chatApiKeyToggle.dataset.handlers = "true";
          chatApiKeyToggle.addEventListener("change", () => {
            void saveSettings({
              ...settings,
              chatApiKeyEnabled: chatApiKeyToggle?.checked ?? true
            });
          });
        }
      }
      if (!chatModelInput) {
        if (apiSection2) {
          let modelLabel2 = apiSection2.querySelector(
            ".qb-support-chat-model-label"
          );
          if (!modelLabel2) {
            modelLabel2 = document.createElement("label");
            modelLabel2.textContent = "Model";
            modelLabel2.className = "qb-support-chat-api-label qb-support-chat-model-label";
            apiSection2.appendChild(modelLabel2);
          }
          const existingInput = apiSection2.querySelector(".qb-support-chat-model");
          if (existingInput && !(existingInput instanceof HTMLSelectElement)) {
            existingInput.remove();
          }
          chatModelInput = createChatModelSelect();
          apiSection2.appendChild(chatModelInput);
        }
      }
      if (!chatSettingsButton) {
        const actions2 = chatRoot.querySelector(".qb-support-chat-actions");
        if (actions2) {
          const button = document.createElement("button");
          button.type = "button";
          button.className = "qb-support-chat-settings-btn";
          button.textContent = "\u8A2D\u5B9A";
          button.setAttribute("aria-label", "\u30C1\u30E3\u30C3\u30C8\u8A2D\u5B9A");
          actions2.insertBefore(button, actions2.firstChild);
          chatSettingsButton = button;
        }
      }
      if (!chatSettingsPanel) {
        const existingPanel = chatRoot.querySelector(".qb-support-chat-settings");
        if (existingPanel instanceof HTMLDivElement) {
          chatSettingsPanel = existingPanel;
        } else {
          const panel2 = document.createElement("div");
          panel2.className = "qb-support-chat-settings";
          panel2.dataset.open = "false";
          const apiSection3 = chatRoot.querySelector(".qb-support-chat-api");
          if (apiSection3) {
            apiSection3.classList.add("qb-support-chat-settings-section");
            panel2.appendChild(apiSection3);
          }
          if (chatPanel && chatMessagesEl) {
            chatPanel.insertBefore(panel2, chatMessagesEl);
          } else {
            chatPanel?.appendChild(panel2);
          }
          chatSettingsPanel = panel2;
        }
      }
      if (chatSettingsPanel) {
        chatSettingsOpen = chatSettingsPanel.dataset.open === "true";
      }
      attachChatModelHandlers();
      ensureChatScrollHandler();
      ensureChatToggle();
      ensureChatResizer();
      ensureChatTemplates();
      if (chatSettingsButton) {
        chatSettingsButton.dataset.shortcut = "Ctrl+S";
        applyButtonVariant(chatSettingsButton, "ghost");
      }
      const chatNewButton = chatRoot.querySelector(
        ".qb-support-chat-new"
      );
      applyButtonVariant(chatNewButton, "ghost");
      applyButtonVariant(chatSendButton, "primary");
      attachChatSettingsHandlers();
      populateChatSettingsPanel();
      return;
    }
    chatRoot = document.createElement("div");
    chatRoot.id = CHAT_ROOT_ID;
    chatPanel = document.createElement("div");
    chatPanel.className = "qb-support-chat-panel";
    const header = document.createElement("div");
    header.className = "qb-support-chat-header";
    const titleWrap = document.createElement("div");
    titleWrap.className = "qb-support-chat-title-wrap";
    const title = document.createElement("div");
    title.className = "qb-support-chat-title";
    title.textContent = "QB Chat";
    chatHeaderModelSelect = createOverlaySelect(
      BACKEND_ALLOWED_MODELS.map((model) => ({ value: model, label: model })),
      "qb-support-chat-model-inline"
    );
    chatHeaderModelSelect.value = settings.chatModel;
    chatHeaderModelSelect.setAttribute("aria-label", "\u30E2\u30C7\u30EB\u9078\u629E");
    titleWrap.appendChild(title);
    titleWrap.appendChild(chatHeaderModelSelect);
    const actions = document.createElement("div");
    actions.className = "qb-support-chat-actions";
    const settingsButton = document.createElement("button");
    settingsButton.type = "button";
    settingsButton.className = "qb-support-chat-settings-btn";
    settingsButton.textContent = "\u8A2D\u5B9A";
    settingsButton.setAttribute("aria-label", "\u30C1\u30E3\u30C3\u30C8\u8A2D\u5B9A");
    chatSettingsButton = settingsButton;
    settingsButton.dataset.shortcut = "Ctrl+S";
    applyButtonVariant(settingsButton, "ghost");
    const resetButton = document.createElement("button");
    resetButton.type = "button";
    resetButton.className = "qb-support-chat-new";
    resetButton.textContent = "\u65B0\u898F";
    resetButton.dataset.shortcut = "Ctrl+N";
    resetButton.addEventListener("click", () => {
      resetChatHistory("\u4F1A\u8A71\u3092\u30EA\u30BB\u30C3\u30C8\u3057\u307E\u3057\u305F");
    });
    applyButtonVariant(resetButton, "ghost");
    actions.appendChild(settingsButton);
    actions.appendChild(resetButton);
    header.appendChild(titleWrap);
    header.appendChild(actions);
    chatSettingsPanel = document.createElement("div");
    chatSettingsPanel.className = "qb-support-chat-settings";
    chatSettingsPanel.dataset.open = "false";
    const apiSection = document.createElement("div");
    apiSection.className = "qb-support-chat-api qb-support-chat-settings-section";
    const apiLabel = document.createElement("label");
    apiLabel.textContent = "OpenAI API Key";
    apiLabel.className = "qb-support-chat-api-label";
    chatApiInput = document.createElement("input");
    chatApiInput.type = "password";
    chatApiInput.className = "qb-support-chat-input qb-support-chat-api-key";
    chatApiInput.placeholder = "sk-...";
    chatApiInput.addEventListener("input", () => {
      updateChatApiKeyStatus();
      if (chatApiKeyVisibilityButton) {
        chatApiKeyVisibilityButton.disabled = !chatApiInput?.value.trim();
      }
    });
    const apiKeyRow = document.createElement("div");
    apiKeyRow.className = "qb-support-chat-api-row";
    apiKeyRow.appendChild(chatApiInput);
    chatApiKeyVisibilityButton = document.createElement("button");
    chatApiKeyVisibilityButton.type = "button";
    chatApiKeyVisibilityButton.className = "qb-support-chat-api-visibility";
    chatApiKeyVisibilityButton.textContent = "\u8868\u793A";
    applyButtonVariant(chatApiKeyVisibilityButton, "ghost");
    chatApiKeyVisibilityButton.addEventListener("click", () => {
      chatApiKeyVisible = !chatApiKeyVisible;
      if (chatApiInput) {
        chatApiInput.type = chatApiKeyVisible ? "text" : "password";
      }
      if (chatApiKeyVisibilityButton) {
        chatApiKeyVisibilityButton.textContent = chatApiKeyVisible ? "\u975E\u8868\u793A" : "\u8868\u793A";
      }
    });
    apiKeyRow.appendChild(chatApiKeyVisibilityButton);
    chatApiKeyStatus = document.createElement("div");
    chatApiKeyStatus.className = "qb-support-chat-api-key-status";
    const apiKeyToggleLabel = document.createElement("label");
    apiKeyToggleLabel.className = "qb-support-toggle qb-support-chat-api-toggle";
    chatApiKeyToggle = document.createElement("input");
    chatApiKeyToggle.type = "checkbox";
    chatApiKeyToggle.className = "qb-support-toggle-input qb-support-chat-api-key-toggle";
    apiKeyToggleLabel.appendChild(chatApiKeyToggle);
    apiKeyToggleLabel.appendChild(makeSpan("\u5229\u7528\u67A0\u306B\u9054\u3057\u305F\u3089\u4FDD\u5B58\u6E08\u307FAPI\u30AD\u30FC\u3092\u4F7F\u7528"));
    chatApiKeyToggle.addEventListener("change", () => {
      void saveSettings({
        ...settings,
        chatApiKeyEnabled: chatApiKeyToggle?.checked ?? true
      });
    });
    const modelLabel = document.createElement("label");
    modelLabel.textContent = "Model";
    modelLabel.className = "qb-support-chat-api-label qb-support-chat-model-label";
    chatModelInput = createChatModelSelect();
    apiSection.appendChild(apiLabel);
    apiSection.appendChild(apiKeyRow);
    apiSection.appendChild(chatApiKeyStatus);
    apiSection.appendChild(apiKeyToggleLabel);
    apiSection.appendChild(modelLabel);
    apiSection.appendChild(chatModelInput);
    attachChatModelHandlers();
    chatSettingsPanel.appendChild(apiSection);
    chatMessagesEl = document.createElement("div");
    chatMessagesEl.className = "qb-support-chat-messages";
    chatStatusField = document.createElement("div");
    chatStatusField.className = "qb-support-chat-status";
    const inputWrap = document.createElement("div");
    inputWrap.className = "qb-support-chat-input-wrap";
    chatInputWrap = inputWrap;
    chatInput = document.createElement("textarea");
    chatInput.className = "qb-support-chat-textarea";
    chatInput.placeholder = "\u8CEA\u554F\u3092\u5165\u529B...";
    chatInput.rows = 3;
    chatSendButton = document.createElement("button");
    chatSendButton.type = "button";
    chatSendButton.className = "qb-support-chat-send";
    chatSendButton.textContent = "\u9001\u4FE1";
    applyButtonVariant(chatSendButton, "primary");
    inputWrap.appendChild(chatInput);
    inputWrap.appendChild(chatSendButton);
    chatPanel.appendChild(header);
    chatPanel.appendChild(chatSettingsPanel);
    chatPanel.appendChild(chatMessagesEl);
    chatPanel.appendChild(chatStatusField);
    chatPanel.appendChild(inputWrap);
    chatRoot.appendChild(chatPanel);
    document.body.appendChild(chatRoot);
    ensureChatToggle();
    ensureChatResizer();
    ensureChatOverlayHandle();
    ensureChatTemplates();
    ensureChatScrollHandler();
    attachChatSettingsHandlers();
    populateChatSettingsPanel();
  }
  function ensureChatResizer() {
    const existing = document.getElementById(CHAT_RESIZER_ID);
    if (existing) {
      chatResizer = existing;
      return;
    }
    chatResizer = document.createElement("div");
    chatResizer.id = CHAT_RESIZER_ID;
    chatResizer.className = "qb-support-chat-resizer";
    chatResizer.addEventListener("pointerdown", (event) => {
      startChatResize(event);
    });
    document.body.appendChild(chatResizer);
  }
  function ensureChatOverlayHandle() {
    const existing = document.getElementById(CHAT_OVERLAY_HANDLE_ID);
    if (existing) {
      chatOverlayHandle = existing;
      return;
    }
    chatOverlayHandle = document.createElement("button");
    chatOverlayHandle.id = CHAT_OVERLAY_HANDLE_ID;
    chatOverlayHandle.type = "button";
    chatOverlayHandle.className = "qb-support-chat-overlay-handle";
    chatOverlayHandle.setAttribute("aria-label", "\u30C1\u30E3\u30C3\u30C8\u3092\u958B\u9589");
    chatOverlayHandle.addEventListener("click", () => {
      void saveSettings({ ...settings, chatOpen: !settings.chatOpen });
    });
    document.body.appendChild(chatOverlayHandle);
  }
  function ensureChatToggle() {
    const existing = document.getElementById(CHAT_TOGGLE_ID);
    if (existing) {
      chatToggle = existing;
      return;
    }
    chatToggle = document.createElement("button");
    chatToggle.id = CHAT_TOGGLE_ID;
    chatToggle.type = "button";
    chatToggle.className = "qb-support-chat-toggle";
    chatToggle.textContent = "<";
    chatToggle.setAttribute("aria-label", "\u30C1\u30E3\u30C3\u30C8\u3092\u958B\u304F");
    chatToggle.dataset.shortcut = CHAT_TOGGLE_SHORTCUT;
    chatToggle.dataset.qbChatOwner = "1";
    chatToggle.addEventListener("click", () => {
      void saveSettings({ ...settings, chatOpen: !settings.chatOpen });
    });
    document.body.appendChild(chatToggle);
  }
  function applyChatSettings() {
    if (!chatRoot || !chatPanel || !chatToggle) return;
    const docEl = document.documentElement;
    docEl.dataset.qbChatOpen = settings.chatOpen ? "true" : "false";
    docEl.dataset.qbChatSide = "right";
    chatRoot.dataset.side = "right";
    chatRoot.dataset.open = settings.chatOpen ? "true" : "false";
    chatToggle.dataset.side = "right";
    chatToggle.dataset.open = settings.chatOpen ? "true" : "false";
    chatToggle.dataset.shortcut = CHAT_TOGGLE_SHORTCUT;
    updateChatToggleLabel();
    applyChatDockLayout();
    ensureChatLayoutHandler();
    if (!settings.chatOpen && chatSettingsOpen) {
      toggleChatSettings(false);
    }
    if (chatApiInput && document.activeElement !== chatApiInput) {
      const apiKeySaved = Boolean(settings.chatApiKey);
      chatApiInput.placeholder = apiKeySaved ? "\u4FDD\u5B58\u6E08\u307F\uFF08\u5909\u66F4\u6642\u306E\u307F\u5165\u529B\uFF09" : "sk-...";
    }
    updateChatApiKeyStatus();
    if (chatApiKeyToggle) {
      chatApiKeyToggle.checked = settings.chatApiKeyEnabled;
    }
    if (chatApiKeyVisibilityButton) {
      const hasKey = Boolean(chatApiInput?.value);
      if (!hasKey) chatApiKeyVisible = false;
      if (chatApiInput) {
        chatApiInput.type = chatApiKeyVisible ? "text" : "password";
      }
      chatApiKeyVisibilityButton.textContent = chatApiKeyVisible ? "\u975E\u8868\u793A" : "\u8868\u793A";
      chatApiKeyVisibilityButton.disabled = !hasKey;
    }
    updateChatModelControls();
  }
  function updateChatApiKeyStatus() {
    if (!chatApiKeyStatus) return;
    const saved = Boolean(settings.chatApiKey);
    const savedValue = settings.chatApiKey?.trim() ?? "";
    const valid = savedValue ? isValidApiKey(savedValue) : false;
    const currentValue = chatApiInput?.value.trim() ?? "";
    let status = "\u672A\u5165\u529B";
    if (saved) {
      status = valid ? "\u5165\u529B\u6E08\u307F" : "\u7121\u52B9";
    } else if (currentValue) {
      status = "\u5165\u529B\u4E2D";
    }
    const suffix = saved && !settings.chatApiKeyEnabled ? " (\u4F7F\u7528\u30AA\u30D5)" : "";
    chatApiKeyStatus.textContent = `API\u30AD\u30FC: ${status}${suffix}`;
  }
  function ensureThemeListener() {
    if (themeQuery) return;
    themeQuery = window.matchMedia("(prefers-color-scheme: dark)");
    themeQuery.addEventListener("change", () => {
      if (settings.themePreference === "system") {
        applyTheme();
      }
    });
  }
  function resolveTheme() {
    if (settings.themePreference === "system") {
      return themeQuery?.matches ? "dark" : "light";
    }
    return settings.themePreference === "dark" ? "dark" : "light";
  }
  function applyTheme() {
    const docEl = document.documentElement;
    docEl.dataset.qbTheme = resolveTheme();
    docEl.dataset.qbAccent = settings.pageAccentEnabled ? "on" : "off";
    scheduleContentThemeRepair();
  }
  var CONTENT_CONTRAST_ROOT_SELECTOR = [
    ".html_renderer",
    ".resultcontent",
    ".resultContent",
    ".result-content",
    "#resultcontent",
    "#answerSection"
  ].join(",");
  var PROTECTED_EXAM_IMAGE_SELECTOR = 'img[src*="/exam_images_kokushi/"]';
  function parseComputedRgb(value) {
    const match = value.match(
      /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i
    );
    if (!match) return null;
    return {
      r: Number(match[1]),
      g: Number(match[2]),
      b: Number(match[3]),
      a: match[4] === void 0 ? 1 : Number(match[4])
    };
  }
  function compositeCssColor(foreground, background) {
    const alpha = Math.max(0, Math.min(1, foreground.a));
    return {
      r: foreground.r * alpha + background.r * (1 - alpha),
      g: foreground.g * alpha + background.g * (1 - alpha),
      b: foreground.b * alpha + background.b * (1 - alpha),
      a: 1
    };
  }
  function getEffectiveElementBackground(element) {
    const layers = [];
    for (let current2 = element; current2; current2 = current2.parentElement) {
      const color = parseComputedRgb(getComputedStyle(current2).backgroundColor);
      if (color && color.a > 0.01) layers.push(color);
      if (color?.a && color.a >= 0.995) break;
    }
    let result = { r: 255, g: 255, b: 255, a: 1 };
    for (let index = layers.length - 1; index >= 0; index -= 1) {
      result = compositeCssColor(layers[index], result);
    }
    return result;
  }
  function relativeLuminance(color) {
    const channels = [color.r, color.g, color.b].map((value) => {
      const normalized = Math.max(0, Math.min(255, value)) / 255;
      return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  }
  function isProtectedContentImageSurface(element) {
    if (element.matches(PROTECTED_EXAM_IMAGE_SELECTOR)) return true;
    const figure = element.closest("figure");
    if (figure?.querySelector(PROTECTED_EXAM_IMAGE_SELECTOR)) return true;
    const paragraph = element.closest("p");
    return Boolean(
      paragraph && Array.from(paragraph.children).some(
        (child) => child.tagName === "FIGURE" && Boolean(child.querySelector(PROTECTED_EXAM_IMAGE_SELECTOR))
      )
    );
  }
  function normalizeDarkContentSurfaces() {
    const roots = Array.from(document.querySelectorAll(CONTENT_CONTRAST_ROOT_SELECTOR));
    const elements = /* @__PURE__ */ new Set();
    roots.forEach((root2) => {
      elements.add(root2);
      root2.querySelectorAll("*").forEach((element) => elements.add(element));
    });
    elements.forEach((element) => {
      element.removeAttribute("data-qb-support-dark-surface");
      element.removeAttribute("data-qb-support-dark-content");
    });
    if (resolveTheme() !== "dark") return;
    let surfaces = 0;
    elements.forEach((element) => {
      if (element.closest("[id^='qb-support-'], [class*='qb-support-']")) return;
      if (isProtectedContentImageSurface(element)) return;
      const computed = getComputedStyle(element);
      if (computed.visibility === "hidden" || computed.display === "none" || Number(computed.opacity) < 0.2) return;
      const ownBackground = parseComputedRgb(computed.backgroundColor);
      if (!ownBackground || ownBackground.a < 0.05) return;
      const background = getEffectiveElementBackground(element);
      const channels = [background.r, background.g, background.b];
      const neutralSpread = Math.max(...channels) - Math.min(...channels);
      if (neutralSpread > 48 || relativeLuminance(background) < 0.45) return;
      element.setAttribute("data-qb-support-dark-surface", "");
      surfaces += 1;
    });
    elements.forEach((element) => {
      if (!element.closest("[data-qb-support-dark-surface]")) return;
      const hasDirectText = Array.from(element.childNodes).some(
        (node) => node.nodeType === Node.TEXT_NODE && Boolean(node.textContent?.trim())
      );
      if (!hasDirectText) return;
      element.setAttribute("data-qb-support-dark-content", "");
    });
    if (surfaces && settings.debugEnabled) {
      console.debug("[QB_SUPPORT][theme] normalized light explanation surfaces", { surfaces });
    }
  }
  function scheduleContentThemeRepair() {
    if (contentThemeRepairFrame !== null) return;
    contentThemeRepairFrame = window.requestAnimationFrame(() => {
      contentThemeRepairFrame = null;
      normalizeDarkContentSurfaces();
    });
  }
  function ensureChatLayoutHandler() {
    if (chatLayoutBound) return;
    chatLayoutBound = true;
    window.addEventListener("resize", () => applyChatDockLayout());
  }
  function ensureChatTemplates() {
    if (window !== window.top) return;
    const existing = document.getElementById(CHAT_TEMPLATE_ID);
    if (existing) {
      chatTemplateBar = existing;
    }
    if (!chatTemplateBar) {
      const bar = document.createElement("div");
      bar.id = CHAT_TEMPLATE_ID;
      bar.className = "qb-support-chat-templates";
      chatTemplateBar = bar;
    }
    if (chatInputWrap && chatTemplateBar.parentElement !== chatInputWrap) {
      const anchor = chatInputWrap.firstChild;
      if (anchor) {
        chatInputWrap.insertBefore(chatTemplateBar, anchor);
      } else {
        chatInputWrap.appendChild(chatTemplateBar);
      }
    }
    updateChatTemplatesUI();
  }
  function getEnabledChatTemplates() {
    return getEnabledChatTemplatesWithIndex().map(({ template }) => template);
  }
  function getEnabledChatTemplatesWithIndex() {
    const count = getTemplateCount();
    const templates = settings.chatTemplates ?? [];
    const list = [];
    for (let i = 0; i < Math.min(count, templates.length); i += 1) {
      const template = templates[i];
      if (!template || !template.enabled || !template.prompt.trim()) continue;
      list.push({ template, index: i });
    }
    return list;
  }
  function getTemplateCount() {
    const raw = settings.chatTemplateCount ?? 0;
    if (!raw) return Math.min(Math.max(1, settings.chatTemplates?.length ?? 1), CHAT_TEMPLATE_MAX);
    return Math.min(Math.max(raw, 1), CHAT_TEMPLATE_MAX);
  }
  function updateTemplateControls() {
    if (templateCountLabel) {
      templateCountLabel.textContent = `\u30C6\u30F3\u30D7\u30EC\u6570: ${getTemplateCount()}`;
    }
    if (templateAddButton) {
      templateAddButton.disabled = getTemplateCount() >= CHAT_TEMPLATE_MAX;
    }
    if (templateRemoveButton) {
      templateRemoveButton.disabled = getTemplateCount() <= 1;
    }
  }
  function updateTemplateCount(nextCount) {
    const clamped = Math.min(Math.max(nextCount, 1), CHAT_TEMPLATE_MAX);
    if (clamped === getTemplateCount()) return;
    const nextTemplates = (settings.chatTemplates ?? []).map((template) => ({ ...template }));
    for (let i = clamped; i < nextTemplates.length; i += 1) {
      nextTemplates[i].enabled = false;
    }
    void saveSettings({
      ...settings,
      chatTemplateCount: clamped,
      chatTemplates: nextTemplates
    });
  }
  var HINT_PHRASE = "\u7D76\u5999\u306A\u30D2\u30F3\u30C8";
  function isHintTemplateSetting(template) {
    const label2 = template.label ?? "";
    const prompt = template.prompt ?? "";
    return label2.includes("\u30D2\u30F3\u30C8") || label2.includes(HINT_PHRASE) || prompt.includes(HINT_PHRASE);
  }
  function getHintTemplate() {
    for (const entry of getEnabledChatTemplatesWithIndex()) {
      if (isHintTemplateSetting(entry.template)) {
        return entry;
      }
    }
    return null;
  }
  function setSectionCollapsed(section, collapsed) {
    if (!section) return;
    section.dataset.collapsed = collapsed ? "true" : "false";
    const title = section.querySelector(".qb-support-section-title");
    if (title) {
      title.setAttribute("aria-expanded", collapsed ? "false" : "true");
    }
  }
  function openTemplateEditor(index) {
    if (window !== window.top) return;
    if (!chatSettingsPanel) {
      ensureChatUI();
    }
    const openPanel = () => {
      toggleChatSettings(true);
      setSectionCollapsed(templateSectionEl, false);
      const row = chatTemplateRows[index];
      if (!row) return;
      row.container.scrollIntoView({ block: "center" });
      row.prompt.focus();
    };
    if (!settings.chatOpen) {
      void saveSettings({ ...settings, chatOpen: true }).then(openPanel);
    } else {
      openPanel();
    }
  }
  function attachTemplateEditJump(button, index) {
    if (button.dataset.editJump === "true") return;
    button.dataset.editJump = "true";
    let hoverTimer = null;
    let pressTimer = null;
    let longPressTriggered = false;
    const clearHover = () => {
      if (hoverTimer) window.clearTimeout(hoverTimer);
      hoverTimer = null;
    };
    const clearPress = () => {
      if (pressTimer) window.clearTimeout(pressTimer);
      pressTimer = null;
    };
    button.addEventListener("mouseenter", () => {
      clearHover();
      hoverTimer = window.setTimeout(() => {
        openTemplateEditor(index);
      }, 900);
    });
    button.addEventListener("mouseleave", clearHover);
    button.addEventListener("pointerdown", (event) => {
      if (event.button && event.button !== 0) return;
      longPressTriggered = false;
      clearPress();
      pressTimer = window.setTimeout(() => {
        longPressTriggered = true;
        openTemplateEditor(index);
      }, 650);
    });
    const cancelPress = () => {
      clearPress();
    };
    button.addEventListener("pointerup", cancelPress);
    button.addEventListener("pointerleave", cancelPress);
    button.addEventListener("pointercancel", cancelPress);
    button.addEventListener(
      "click",
      (event) => {
        if (!longPressTriggered) return;
        event.preventDefault();
        event.stopPropagation();
        longPressTriggered = false;
      },
      true
    );
  }
  function appendHintDraft(message, draft) {
    const base = message.trim();
    if (!draft) return base;
    if (base.includes("\u4ECA\u306E\u8003\u5BDF\u306F\u4EE5\u4E0B\u3067\u3059")) return base;
    return `${base}\u4ECA\u306E\u8003\u5BDF\u306F\u4EE5\u4E0B\u3067\u3059."${draft}"`;
  }
  function buildHintQuickMessage(draft) {
    const base = "\u7D76\u5999\u306A\u30D2\u30F3\u30C8\uFF08\u7B54\u3048\u3042\u308A\u304D\u3067\u306A\u304F\u3001\u6240\u898B\u3084\u75C7\u72B6\u304B\u3089\u63A8\u8AD6\u3059\u308B\u8996\u70B9\u3067\u601D\u8003\u529B\u3092\u990A\u3046\u7B54\u3048\u306B\u8FEB\u308A\u3059\u304E\u306A\u3044\u3082\u306E\uFF09\u3092\u3069\u3046\u305E\u3002";
    return appendHintDraft(base, draft);
  }
  function isEligibleHintDraftSource(target) {
    if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return false;
    if (target instanceof HTMLInputElement) {
      const type = (target.type || "text").toLowerCase();
      if (type === "password" || type === "hidden" || type === "checkbox" || type === "radio" || type === "button" || type === "submit" || type === "file") {
        return false;
      }
    }
    if (target.classList.contains("qb-support-chat-api-key")) return false;
    return true;
  }
  function resolveHintDraft() {
    const chatDraft = chatInput?.value?.trim() ?? "";
    if (chatDraft) return chatDraft;
    const chatTextarea = document.querySelector(
      ".qb-support-chat-textarea"
    );
    const fallbackDraft = chatTextarea?.value?.trim() ?? "";
    if (fallbackDraft) return fallbackDraft;
    if (lastHintDraftSource && document.contains(lastHintDraftSource)) {
      const value = lastHintDraftSource.value?.trim() ?? "";
      if (value) return value;
    }
    return "";
  }
  function updateHintQuickButton() {
    if (!CHAT_ENABLED) {
      hintQuickButton?.remove();
      hintQuickButton = null;
      return;
    }
    if (window !== window.top) return;
    const hintEntry = getHintTemplate();
    if (!hintEntry) {
      if (hintQuickButton) {
        hintQuickButton.remove();
        hintQuickButton = null;
      }
      return;
    }
    const revealButton = getAnswerRevealButton(document);
    if (!revealButton) {
      if (hintQuickButton) {
        hintQuickButton.remove();
        hintQuickButton = null;
      }
      return;
    }
    if (!hintQuickButton) {
      hintQuickButton = document.createElement("button");
      hintQuickButton.type = "button";
      hintQuickButton.className = "qb-support-chat-template-btn qb-support-hint-quick";
      applyButtonVariant(hintQuickButton, "accent");
    }
    hintQuickButton.textContent = "\u30D2\u30F3\u30C8";
    if (hintEntry.template.shortcut) {
      hintQuickButton.dataset.shortcut = hintEntry.template.shortcut;
    } else {
      hintQuickButton.removeAttribute("data-shortcut");
    }
    hintQuickButton.onclick = () => {
      if (!chatInput) {
        ensureChatUI();
      }
      const message = buildHintQuickMessage(resolveHintDraft());
      void sendTemplateMessage(message);
    };
    attachTemplateEditJump(hintQuickButton, hintEntry.index);
    const parent = revealButton.parentElement;
    if (!parent) return;
    if (hintQuickButton.parentElement !== parent || hintQuickButton.nextSibling !== revealButton) {
      parent.insertBefore(hintQuickButton, revealButton);
    }
  }
  function updateChatTemplatesUI() {
    if (!chatTemplateBar) return;
    const templateBar = chatTemplateBar;
    const templates = getEnabledChatTemplatesWithIndex();
    templateBar.innerHTML = "";
    if (templates.length === 0) {
      templateBar.style.display = "none";
      updateHintQuickButton();
      return;
    }
    templateBar.style.display = "flex";
    templates.forEach(({ template, index }) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "qb-support-chat-template-btn";
      applyButtonVariant(button, "accent");
      button.textContent = template.label || `\u30C6\u30F3\u30D7\u30EC${index + 1}`;
      if (template.shortcut) {
        button.dataset.shortcut = template.shortcut;
      }
      button.addEventListener("click", () => {
        void sendTemplateMessage(template);
      });
      attachTemplateEditJump(button, index);
      templateBar.appendChild(button);
    });
    updateHintQuickButton();
  }
  function createChatModelSelect() {
    const select = createOverlaySelect(
      BACKEND_ALLOWED_MODELS.map((model) => ({ value: model, label: model })),
      "qb-support-chat-input qb-support-chat-model"
    );
    select.value = resolveBackendModel(settings.chatModel);
    return select;
  }
  function attachChatModelHandlers() {
    const bind = (select) => {
      if (!select) return;
      if (select.dataset.handlers === "true") return;
      select.dataset.handlers = "true";
      select.addEventListener("change", () => {
        const nextModel = select.value ?? "";
        if (!nextModel) return;
        void saveSettings({ ...settings, chatModel: nextModel });
        setChatStatus(`\u30E2\u30C7\u30EB\u3092 ${nextModel} \u306B\u8A2D\u5B9A\u3057\u307E\u3057\u305F`, false);
      });
    };
    bind(chatModelInput);
    bind(chatHeaderModelSelect);
  }
  function attachChatSettingsHandlers() {
    if (!chatSettingsButton) return;
    if (chatSettingsButton.dataset.handlers === "true") return;
    chatSettingsButton.dataset.handlers = "true";
    chatSettingsButton.addEventListener("click", () => {
      toggleChatSettings();
    });
  }
  function toggleChatSettings(force) {
    if (!chatSettingsPanel || !chatSettingsButton) return;
    const nextOpen = typeof force === "boolean" ? force : !chatSettingsOpen;
    if (chatSettingsOpen && !nextOpen) {
      void commitSettingsFromPanel();
    }
    chatSettingsOpen = nextOpen;
    chatSettingsPanel.dataset.open = chatSettingsOpen ? "true" : "false";
    chatSettingsButton.dataset.open = chatSettingsOpen ? "true" : "false";
    chatSettingsButton.setAttribute("aria-expanded", chatSettingsOpen ? "true" : "false");
  }
  async function closeSettingsPanel() {
    await commitSettingsFromPanel();
    await saveSettings({ ...settings, enabled: false });
  }
  async function commitSettingsFromPanel() {
    let next = { ...settings };
    let hasChanges = false;
    const applyUpdate = (key, value) => {
      if (settings[key] !== value) {
        next = { ...next, [key]: value };
        hasChanges = true;
      }
    };
    const pendingApiKey = chatApiInput?.value.trim() ?? "";
    if (pendingApiKey && pendingApiKey !== settings.chatApiKey) {
      applyUpdate("chatApiKey", pendingApiKey);
    }
    if (chatApiInput) chatApiInput.value = "";
    if (chatApiKeyToggle) {
      applyUpdate("chatApiKeyEnabled", chatApiKeyToggle.checked);
    }
    const commonPrompt = commonPromptInput?.value.trim() ?? "";
    if (commonPrompt !== (settings.commonPrompt ?? "")) {
      applyUpdate("commonPrompt", commonPrompt);
    }
    const nextLevel = explanationLevelSelect?.value ?? settings.explanationLevel;
    if (nextLevel !== settings.explanationLevel) {
      applyUpdate("explanationLevel", nextLevel);
    }
    const nextPrompts = {
      highschool: explanationPromptInputs.highschool?.value.trim() ?? "",
      "med-junior": explanationPromptInputs["med-junior"]?.value.trim() ?? "",
      "med-senior": explanationPromptInputs["med-senior"]?.value.trim() ?? ""
    };
    const currentPrompts = settings.explanationPrompts ?? {
      highschool: "",
      "med-junior": "",
      "med-senior": ""
    };
    const promptsChanged = nextPrompts.highschool !== (currentPrompts.highschool ?? "") || nextPrompts["med-junior"] !== (currentPrompts["med-junior"] ?? "") || nextPrompts["med-senior"] !== (currentPrompts["med-senior"] ?? "");
    if (promptsChanged) {
      applyUpdate("explanationPrompts", nextPrompts);
    }
    if (navPrevInput && navNextInput && revealInput && optionInputs.length) {
      const optionKeys = optionInputs.map((input) => normalizeShortcut(input.value)).filter(Boolean);
      const navPrevKey = normalizeShortcut(navPrevInput.value ?? "");
      const navNextKey = normalizeShortcut(navNextInput.value ?? "");
      const revealKey = normalizeShortcut(revealInput.value ?? "");
      if (navPrevKey && navNextKey && revealKey && optionKeys.length) {
        applyUpdate("navPrevKey", navPrevKey);
        applyUpdate("navNextKey", navNextKey);
        applyUpdate("revealKey", revealKey);
        applyUpdate("copyKey", normalizeShortcut(copyInput?.value ?? "") || defaultSettings.copyKey);
        applyUpdate("optionKeys", optionKeys);
        if (shortcutsToggle) {
          applyUpdate("shortcutsEnabled", shortcutsToggle.checked);
        }
        if (searchToggle) {
          applyUpdate("searchVisible", searchToggle.checked);
        }
        if (noteToggle) {
          applyUpdate("noteVisible", noteToggle.checked);
        }
      }
    }
    if (chatTemplateRows.length) {
      const nextTemplates = chatTemplateRows.map((row, index) => {
        const label2 = row.label.value.trim() || `\u30C6\u30F3\u30D7\u30EC${index + 1}`;
        const shortcut = normalizeShortcut(row.shortcut.value);
        const prompt = row.prompt.value.trim();
        return {
          enabled: row.enabled.checked,
          label: label2,
          shortcut,
          prompt
        };
      });
      const hasInvalidTemplate = nextTemplates.some(
        (template) => template.enabled && !template.prompt
      );
      if (hasInvalidTemplate) {
        setStatus("\u6709\u52B9\u306A\u30C6\u30F3\u30D7\u30EC\u306F\u30D7\u30ED\u30F3\u30D7\u30C8\u5FC5\u9808\u3067\u3059", true);
      } else if (JSON.stringify(nextTemplates) !== JSON.stringify(settings.chatTemplates ?? [])) {
        applyUpdate("chatTemplates", nextTemplates);
      }
    }
    if (hasChanges) {
      await saveSettings(next);
    }
  }
  function populateChatSettingsPanel() {
    if (!chatSettingsPanel) return;
    if (chatSettingsPanel.dataset.populated === "true") return;
    const sections = [
      authSectionEl,
      displaySectionEl,
      shortcutSectionEl,
      explanationSectionEl,
      templateSectionEl
    ];
    sections.forEach((section) => {
      if (section) chatSettingsPanel?.appendChild(section);
    });
    chatSettingsPanel.dataset.populated = "true";
  }
  function resolveBackendBaseUrl() {
    const raw = DEFAULT_BACKEND_URL.trim();
    if (!raw) return null;
    try {
      return new URL(raw).toString();
    } catch {
      return null;
    }
  }
  function resolveBackendSettingsUrl() {
    const base = resolveBackendBaseUrl();
    if (!base) return null;
    try {
      const url = new URL(base);
      let path = url.pathname.replace(/\/+$/, "");
      if (!path) {
        path = "/settings";
      } else if (!path.endsWith("/settings")) {
        path = `${path}/settings`;
      }
      url.pathname = path;
      return url.toString();
    } catch {
      return null;
    }
  }
  function isValidApiKey(raw) {
    return /^sk-\S+$/.test(raw);
  }
  function resolveBackendAuthStartUrl() {
    const base = resolveBackendBaseUrl();
    if (!base) return null;
    try {
      const url = new URL(base);
      let path = url.pathname.replace(/\/+$/, "");
      if (!path) {
        path = "/auth/start";
      } else if (!path.endsWith("/auth/start")) {
        path = `${path}/auth/start`;
      }
      url.pathname = path;
      return url.toString();
    } catch {
      return null;
    }
  }
  function resolveBackendAuthSessionUrl(state) {
    const base = resolveBackendBaseUrl();
    if (!base) return null;
    try {
      const url = new URL(base);
      let path = url.pathname.replace(/\/+$/, "");
      if (!path) {
        path = "/auth/session";
      } else if (!path.endsWith("/auth/session")) {
        path = `${path}/auth/session`;
      }
      url.pathname = path;
      url.searchParams.set("state", state);
      return url.toString();
    } catch {
      return null;
    }
  }
  function resolveBackendModel(model) {
    const trimmed = typeof model === "string" ? model.trim() : "";
    return BACKEND_ALLOWED_MODELS.includes(trimmed) ? trimmed : BACKEND_DEFAULT_MODEL;
  }
  function updateChatModelControls() {
    const options2 = chatFallback.usingApi ? [FALLBACK_MODEL] : BACKEND_ALLOWED_MODELS;
    const selected = chatFallback.usingApi ? FALLBACK_MODEL : resolveBackendModel(settings.chatModel);
    for (const select of [chatModelInput, chatHeaderModelSelect]) {
      if (!select) continue;
      updateModelSelectOptions(select, options2, selected);
      select.disabled = chatFallback.usingApi;
    }
  }
  function updateModelSelectOptions(select, options2, selected) {
    if (!select) return;
    const signature = options2.join("|");
    if (select.dataset.optionSignature !== signature) {
      select.dataset.optionSignature = signature;
      select.innerHTML = "";
      options2.forEach((model) => {
        const option = document.createElement("option");
        option.value = model;
        option.textContent = model;
        select.appendChild(option);
      });
    }
    if (select.value !== selected && document.activeElement !== select) {
      select.value = selected;
    }
  }
  async function resolveChatAuth() {
    if (!authProfile) throw new Error("Google\u3067\u30ED\u30B0\u30A4\u30F3\u3057\u3066\u304F\u3060\u3055\u3044");
    const backendBaseUrl = resolveBackendBaseUrl();
    if (!backendBaseUrl) {
      throw new Error("\u30D0\u30C3\u30AF\u30A8\u30F3\u30C9URL\u304C\u672A\u8A2D\u5B9A\u3067\u3059\u3002\u7BA1\u7406\u8005\u306B\u9023\u7D61\u3057\u3066\u304F\u3060\u3055\u3044");
    }
    const token = await ensureAuthAccessToken(false);
    if (!token) {
      throw new Error("\u8A8D\u8A3C\u30C8\u30FC\u30AF\u30F3\u3092\u53D6\u5F97\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F");
    }
    return { mode: "backend", backendUrl: backendBaseUrl, authToken: token };
  }
  async function sendTemplateMessage(template) {
    if (!CHAT_ENABLED) return;
    const rawMessage = typeof template === "string" ? template : template.prompt;
    if (!rawMessage.trim()) return;
    const message = applyTemplateConstraints(rawMessage, template);
    if (!chatInput || !chatMessagesEl) {
      ensureChatUI();
    }
    await saveSettings({ ...settings, chatOpen: true });
    if (!chatInput) return;
    chatInput.value = message;
    void handleChatSend();
  }
  function applyTemplateConstraints(message, template) {
    if (typeof template !== "string" && isHintTemplateSetting(template)) {
      return appendHintDraft(message, resolveHintDraft());
    }
    return message;
  }
  function applyButtonVariant(button, variant) {
    if (!button) return;
    button.classList.add("qb-support-btn", `qb-support-btn--${variant}`);
  }
  function applyChatDockLayout() {
    if (window !== window.top) return;
    const body = document.body;
    if (!body || !chatRoot) return;
    const isBottomOverlay = shouldUseBottomOverlay();
    const showDock = settings.chatOpen && !isBottomOverlay;
    const layoutMode = isBottomOverlay ? "overlay-bottom" : showDock ? "dock" : "overlay";
    document.documentElement.dataset.qbChatLayout = layoutMode;
    chatRoot.dataset.mode = layoutMode;
    body.style.marginRight = "";
    body.style.transition = "";
    document.documentElement.style.overflowX = "";
    body.classList.toggle(CHAT_DOCK_CLASS, showDock);
    if (chatResizer) {
      chatResizer.dataset.active = showDock ? "true" : "false";
    }
    if (chatOverlayHandle) {
      chatOverlayHandle.dataset.active = isBottomOverlay ? "true" : "false";
      chatOverlayHandle.dataset.open = settings.chatOpen ? "true" : "false";
    }
    if (showDock) {
      const dockWidth = getDockWidth();
      setChatDockWidth(dockWidth);
    }
    const shouldFocus = settings.chatOpen && (!lastChatOpen || lastChatLayout !== layoutMode);
    lastChatOpen = settings.chatOpen;
    lastChatLayout = layoutMode;
    if (shouldFocus) {
      focusChatInput();
    }
  }
  function shouldUseBottomOverlay() {
    const width = window.innerWidth || 0;
    const height = window.innerHeight || 1;
    return width / height <= 1.2;
  }
  function getDockWidth() {
    const min = CHAT_DOCK_MIN_WIDTH;
    const max = getDockMaxWidth();
    if (!chatDockWidth) {
      const target = Math.floor(window.innerWidth * CHAT_DOCK_TARGET_RATIO);
      chatDockWidth = Math.min(max, Math.max(min, target));
    }
    if (chatDockWidth < min) chatDockWidth = min;
    if (chatDockWidth > max) chatDockWidth = max;
    return chatDockWidth;
  }
  function getDockMaxWidth() {
    return Math.max(CHAT_DOCK_MIN_WIDTH, window.innerWidth - CHAT_DOCK_GAP);
  }
  function setChatDockWidth(width) {
    const max = getDockMaxWidth();
    chatDockWidth = Math.min(Math.max(CHAT_DOCK_MIN_WIDTH, width), max);
    const value = `${chatDockWidth}px`;
    chatRoot?.style.setProperty("--qb-support-chat-dock-width", value);
    chatResizer?.style.setProperty("--qb-support-chat-dock-width", value);
    document.body?.style.setProperty("--qb-support-chat-dock-width", value);
    chatTemplateBar?.style.setProperty("--qb-support-chat-dock-width", value);
  }
  function startChatResize(event) {
    if (!settings.chatOpen || !chatResizer) return;
    if (!document.body.classList.contains(CHAT_DOCK_CLASS)) return;
    captureQuestionImageBaseSizes();
    chatResizeActive = true;
    chatResizer.setPointerCapture(event.pointerId);
    event.preventDefault();
    const onMove = (ev) => {
      if (!chatResizeActive) return;
      const width = Math.round(window.innerWidth - ev.clientX);
      const min = CHAT_DOCK_MIN_WIDTH;
      const max = getDockMaxWidth();
      setChatDockWidth(Math.min(Math.max(min, width), max));
    };
    const onUp = (ev) => {
      chatResizeActive = false;
      chatResizer?.releasePointerCapture(ev.pointerId);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  }
  function updateChatToggleLabel() {
    if (!chatToggle) return;
    const layout = document.documentElement.dataset.qbChatLayout;
    const open = settings.chatOpen;
    if (layout === "overlay-bottom") {
      chatToggle.textContent = open ? "\u25BC" : "\u25B2";
    } else {
      chatToggle.textContent = open ? ">" : "<";
    }
    chatToggle.setAttribute("aria-label", open ? "\u30C1\u30E3\u30C3\u30C8\u3092\u9589\u3058\u308B" : "\u30C1\u30E3\u30C3\u30C8\u3092\u958B\u304F");
  }
  function focusChatInput() {
    if (!chatInput) return;
    window.setTimeout(() => {
      chatInput?.focus();
    }, 0);
  }
  function toggleChatInputFocus() {
    if (!CHAT_ENABLED) return;
    ensureChatUI();
    if (!chatInput) return;
    const isActive = document.activeElement === chatInput;
    if (isActive) {
      chatInput.blur();
      return;
    }
    if (!settings.chatOpen) {
      void saveSettings({ ...settings, chatOpen: true }).then(() => {
        focusChatInput();
      });
      return;
    }
    focusChatInput();
  }
  function attachChatHandlers() {
    if (!chatPanel || chatPanel.dataset.handlers === "true") return;
    chatPanel.dataset.handlers = "true";
    chatSendButton?.addEventListener("click", () => {
      void handleChatSend();
    });
    chatInput?.addEventListener("compositionstart", () => {
      chatComposing = true;
    });
    chatInput?.addEventListener("compositionend", () => {
      chatComposing = false;
    });
    chatInput?.addEventListener("keydown", (event) => {
      if (isShortcutMatch(event, CHAT_INPUT_TOGGLE_SHORTCUT) && !event.isComposing && !chatComposing) {
        consumeShortcutEvent(event);
        toggleChatInputFocus();
        return;
      }
      if (event.key === "Enter" && !event.shiftKey && !event.isComposing && !chatComposing) {
        event.preventDefault();
        void handleChatSend();
      }
    });
  }
  async function handleChatSend() {
    if (!chatInput || !chatMessagesEl || chatRequestPending) return;
    const userMessage = chatInput.value.trim();
    if (!userMessage) return;
    const requestId = createChatRequestId();
    const session = chatFallback;
    activeChatRequestId = requestId;
    chatRequestPending = true;
    const current2 = () => activeChatRequestId === requestId && chatFallback === session;
    let placeholder = null;
    let received = "";
    try {
      const auth = session.usingApi ? null : await resolveChatAuth();
      if (!current2()) return;
      const snapshot = await resolveQuestionSnapshot();
      if (!current2()) return;
      if (snapshot) updateSnapshot(snapshot);
      if (!current2()) return;
      let context;
      const questionContext = () => {
        if (!snapshot) throw new Error("\u554F\u984C\u60C5\u5831\u3092\u8AAD\u307F\u8FBC\u3081\u307E\u305B\u3093\u3067\u3057\u305F\u3002\u8A2D\u554F\u306E\u8868\u793A\u5F8C\u306B\u518D\u9001\u3057\u3066\u304F\u3060\u3055\u3044");
        return context ?? (context = buildContextInput(snapshot));
      };
      const instructions = buildChatInstructions();
      const send = async (route, input, previousResponseId, model, onText) => {
        if (!current2()) throw new Error("\u4F1A\u8A71\u304C\u5207\u308A\u66FF\u308F\u308A\u307E\u3057\u305F");
        return requestChatResponseStream({ requestId, input, instructions, previousResponseId, model }, route, onText);
      };
      chatInput.value = "";
      setChatStatus("", false);
      appendChatMessage("user", userMessage);
      placeholder = appendChatMessage("assistant", "\u56DE\u7B54\u4E2D...", { pending: true });
      const backendModel = resolveBackendModel(settings.chatModel);
      const apiLabel = `OpenAI API \xB7 ${FALLBACK_MODEL}`;
      if (session.usingApi && placeholder) setChatMessageMeta(placeholder, apiLabel);
      const response = await session.send({
        current: current2,
        primary: async (onText) => {
          if (!auth) throw new Error("\u30ED\u30B0\u30A4\u30F3\u304C\u5FC5\u8981\u3067\u3059");
          const input = chatLastResponseId ? [{ role: "user", content: userMessage }] : replayChat(await questionContext(), chatHistory, userMessage);
          return send(auth, input, chatLastResponseId, backendModel, onText);
        },
        readKey: () => {
          const key = settings.chatApiKey?.trim() ?? "";
          return settings.chatApiKeyEnabled && isValidApiKey(key) ? key : "";
        },
        api: async (apiKey, model, onText) => {
          const input = replayChat(await questionContext(), chatHistory, userMessage);
          return send({ mode: "apiKey", apiKey }, input, null, model, onText);
        },
        switched: () => {
          chatLastResponseId = null;
          updateChatModelControls();
          setChatStatus("\u5229\u7528\u67A0\u306B\u9054\u3057\u305F\u305F\u3081\u3001\u3053\u306E\u4F1A\u8A71\u3092OpenAI API\u306B\u5207\u308A\u66FF\u3048\u307E\u3057\u305F", false);
          if (placeholder) setChatMessageMeta(placeholder, apiLabel);
        },
        onText: (delta) => {
          received += delta;
          if (placeholder) {
            setChatMessageContent(placeholder, "assistant", received);
            placeholder.classList.remove("is-pending");
            scrollChatToBottom();
          }
        }
      });
      if (!current2()) return;
      const text = response.text || received;
      if (placeholder) {
        setChatMessageContent(placeholder, "assistant", text || "\u5FDC\u7B54\u304C\u3042\u308A\u307E\u305B\u3093");
        placeholder.classList.remove("is-pending");
        const usage = response.usage && formatUsageMeta(
          response.usage,
          session.usingApi ? FALLBACK_MODEL : backendModel,
          session.usingApi ? "apiKey" : "backend"
        );
        if (usage) setChatMessageMeta(placeholder, session.usingApi ? `${apiLabel} \xB7 ${usage}` : usage);
      }
      chatHistory.push({ role: "user", content: userMessage });
      if (text) chatHistory.push({ role: "assistant", content: text });
      chatLastResponseId = session.usingApi ? null : response.responseId;
    } catch (error) {
      if (!current2()) return;
      if (placeholder) {
        setChatMessageContent(placeholder, "assistant", received || "\u5FDC\u7B54\u306B\u5931\u6557\u3057\u307E\u3057\u305F");
        placeholder.classList.remove("is-pending");
        chatHistory.push({ role: "user", content: userMessage });
        if (received) chatHistory.push({ role: "assistant", content: received });
        chatLastResponseId = null;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (isAuthPromptMessage(message)) showChatAuthPrompt(message);
      else setChatStatus(message, true);
    } finally {
      if (current2()) {
        chatRequestPending = false;
        activeChatRequestId = null;
      }
    }
  }
  function appendChatMessage(role, content, options2) {
    if (!chatMessagesEl) return null;
    const message = document.createElement("div");
    message.className = `qb-support-chat-msg is-${role}`;
    if (options2?.pending) message.classList.add("is-pending");
    setChatMessageContent(message, role, content);
    if (role === "assistant") {
      ensureCopyButton(message);
    }
    if (role === "user") {
      applyUserMessageCollapse(message, content);
    }
    chatMessagesEl.appendChild(message);
    scrollChatToBottom();
    return message;
  }
  function setChatMessageContent(message, role, content) {
    message.dataset.raw = content;
    let contentEl = message.querySelector(".qb-support-chat-content");
    if (!contentEl) {
      contentEl = document.createElement("div");
      contentEl.className = "qb-support-chat-content";
      message.insertBefore(contentEl, message.firstChild);
    }
    if (role === "assistant") {
      contentEl.innerHTML = renderMarkdown(content);
    } else {
      contentEl.textContent = content;
    }
  }
  function ensureChatScrollHandler() {
    if (!chatMessagesEl) return;
    if (chatMessagesEl.dataset.scrollHandlers === "true") return;
    chatMessagesEl.dataset.scrollHandlers = "true";
    chatAutoScrollEnabled = isChatNearBottom();
    chatLastScrollTop = chatMessagesEl.scrollTop;
    chatMessagesEl.addEventListener("scroll", () => {
      const currentTop = chatMessagesEl?.scrollTop ?? 0;
      if (chatScrollProgrammatic) {
        chatScrollProgrammatic = false;
        chatLastScrollTop = currentTop;
        return;
      }
      if (currentTop < chatLastScrollTop) {
        chatAutoScrollEnabled = false;
      } else if (isChatNearBottom()) {
        chatAutoScrollEnabled = true;
      }
      chatLastScrollTop = currentTop;
    });
  }
  function isChatNearBottom() {
    if (!chatMessagesEl) return true;
    const threshold = 24;
    const bottom = chatMessagesEl.scrollHeight - chatMessagesEl.clientHeight;
    return bottom - chatMessagesEl.scrollTop <= threshold;
  }
  function scrollChatToBottom(force = false) {
    if (!chatMessagesEl) return;
    if (!force && !chatAutoScrollEnabled) return;
    chatScrollProgrammatic = true;
    chatMessagesEl.scrollTop = chatMessagesEl.scrollHeight;
  }
  function renderMarkdown(text) {
    const escaped = escapeHtml(text.replace(/\r\n/g, "\n"));
    const codeBlocks = [];
    const withBlocks = escaped.replace(/```([\s\S]*?)```/g, (_, code) => {
      const block = `<pre class="qb-support-code"><code>${code.trim()}</code></pre>`;
      codeBlocks.push(block);
      return `@@QB_CODEBLOCK_${codeBlocks.length - 1}@@`;
    });
    let html = withBlocks;
    html = html.replace(/^######\s+(.+)$/gm, '<h6 class="qb-support-md-h6">$1</h6>');
    html = html.replace(/^#####\s+(.+)$/gm, '<h5 class="qb-support-md-h5">$1</h5>');
    html = html.replace(/^####\s+(.+)$/gm, '<h4 class="qb-support-md-h4">$1</h4>');
    html = html.replace(/^###\s+(.+)$/gm, '<h3 class="qb-support-md-h3">$1</h3>');
    html = html.replace(/^##\s+(.+)$/gm, '<h2 class="qb-support-md-h2">$1</h2>');
    html = html.replace(/^#\s+(.+)$/gm, '<h1 class="qb-support-md-h1">$1</h1>');
    html = html.replace(/`([^`]+)`/g, "<code>$1</code>");
    html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    html = html.replace(/\*([^*]+)\*/g, "<em>$1</em>");
    html = html.replace(/\n/g, "<br>");
    html = html.replace(/@@QB_CODEBLOCK_(\d+)@@/g, (_, index) => {
      const block = codeBlocks[Number(index)];
      return block ?? "";
    });
    return html;
  }
  function escapeHtml(text) {
    return text.replace(/[&<>"']/g, (char) => {
      switch (char) {
        case "&":
          return "&amp;";
        case "<":
          return "&lt;";
        case ">":
          return "&gt;";
        case '"':
          return "&quot;";
        case "'":
          return "&#39;";
        default:
          return char;
      }
    });
  }
  function setChatMessageMeta(message, meta) {
    let metaEl = message.querySelector(".qb-support-chat-meta");
    const copyButton2 = message.querySelector(".qb-support-chat-copy");
    if (!metaEl) {
      metaEl = document.createElement("div");
      metaEl.className = "qb-support-chat-meta";
      if (copyButton2) {
        message.insertBefore(metaEl, copyButton2);
      } else {
        message.appendChild(metaEl);
      }
    }
    metaEl.textContent = meta;
  }
  function ensureCopyButton(message) {
    if (message.querySelector(".qb-support-chat-copy")) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "qb-support-chat-copy";
    applyButtonVariant(button, "ghost");
    button.textContent = "\u30B3\u30D4\u30FC";
    button.addEventListener("click", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const text = message.dataset.raw ?? "";
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        button.textContent = "\u30B3\u30D4\u30FC\u6E08\u307F";
        window.setTimeout(() => {
          button.textContent = "\u30B3\u30D4\u30FC";
        }, 1200);
      } catch {
        button.textContent = "\u5931\u6557";
        window.setTimeout(() => {
          button.textContent = "\u30B3\u30D4\u30FC";
        }, 1200);
      }
    });
    message.appendChild(button);
  }
  function applyUserMessageCollapse(message, content) {
    const words = content.trim().split(/\s+/).filter(Boolean);
    if (words.length <= 400) return;
    const preview = `${words.slice(0, 400).join(" ")} \u2026 (\u30AF\u30EA\u30C3\u30AF\u3067\u5C55\u958B)`;
    const contentEl = message.querySelector(".qb-support-chat-content");
    if (!contentEl) return;
    message.classList.add("is-collapsible", "is-collapsed");
    contentEl.textContent = preview;
    message.dataset.full = content;
    message.dataset.preview = preview;
    message.addEventListener("click", () => {
      const collapsed = message.classList.toggle("is-collapsed");
      const nextText = collapsed ? message.dataset.preview : message.dataset.full;
      if (nextText) {
        const targetEl = message.querySelector(".qb-support-chat-content");
        if (targetEl) targetEl.textContent = nextText;
      }
    });
  }
  var MODEL_PRICING_USD_PER_1M = {
    "gpt-5.2": { input: 10, output: 30 },
    "gpt-5.2-chat-latest": { input: 10, output: 30 },
    "gpt-5": { input: 10, output: 30 },
    "gpt-4.1": { input: 5, output: 15 },
    "gpt-4o": { input: 5, output: 15 }
  };
  var USD_TO_JPY = 155;
  function shouldShowUsageMeta() {
    const email = authProfile?.email?.trim().toLowerCase() ?? "";
    return email === USAGE_META_EMAIL;
  }
  function formatUsageMeta(usage, model, mode) {
    if (!shouldShowUsageMeta()) return null;
    const inputTokens = usage.input_tokens ?? 0;
    const outputTokens = usage.output_tokens ?? 0;
    const totalTokens = usage.total_tokens ?? inputTokens + outputTokens;
    if (!totalTokens) return null;
    const pricing = MODEL_PRICING_USD_PER_1M[model];
    const cost = pricing ? (inputTokens * pricing.input + outputTokens * pricing.output) / 1e6 * USD_TO_JPY : null;
    const costLabel = cost !== null ? `\xA5${cost.toFixed(2)} (\u6982\u7B97)` : "\xA5-";
    const source = mode === "backend" ? "backend" : "frontend";
    return `source: ${source} \u30FB model: ${model} \u30FB tokens: ${totalTokens} (in ${inputTokens} / out ${outputTokens}) \u30FB ${costLabel}`;
  }
  function createChatRequestId() {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
      return crypto.randomUUID();
    }
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }
  async function resolveQuestionSnapshot() {
    const local = extractQuestionSnapshot(document, location.href);
    if (local) return local;
    if (window !== window.top) return currentSnapshot;
    const snapshot = await requestQuestionSnapshotFromFrame(900);
    return snapshot ?? null;
  }
  function buildChatInstructions() {
    const levelKey = settings.explanationLevel ?? "med-junior";
    const levelLabel = EXPLANATION_LEVEL_LABELS[levelKey] ?? levelKey;
    const prompt = settings.explanationPrompts?.[levelKey] ?? "";
    const commonPrompt = settings.commonPrompt?.trim() ?? "";
    return [
      "\u3042\u306A\u305F\u306FQB\u554F\u984C\u96C6\u306E\u5B66\u7FD2\u652F\u63F4\u30A2\u30B7\u30B9\u30BF\u30F3\u30C8\u3067\u3059\u3002",
      "\u4E0E\u3048\u3089\u308C\u305F\u554F\u984C\u6587\u30FB\u9078\u629E\u80A2\u30FB\u6DFB\u4ED8\u753B\u50CF\u306B\u57FA\u3065\u3044\u3066\u3001\u65E5\u672C\u8A9E\u3067\u7C21\u6F54\u306B\u7B54\u3048\u3066\u304F\u3060\u3055\u3044\u3002",
      "\u60C5\u5831\u304C\u4E0D\u8DB3\u3057\u3066\u3044\u308B\u5834\u5408\u306F\u3001\u305D\u306E\u65E8\u3092\u4F1D\u3048\u3066\u304F\u3060\u3055\u3044\u3002",
      commonPrompt,
      `\u89E3\u8AAC\u30EC\u30D9\u30EB: ${levelLabel}`,
      prompt
    ].join("\n");
  }
  async function buildContextInput(snapshot) {
    const resolvedImages = await loadSnapshotImages(snapshot);
    const content = [];
    content.push({
      type: "input_text",
      text: buildQuestionContext(snapshot, resolvedImages.length)
    });
    for (const imageUrl of resolvedImages) {
      content.push({ type: "input_image", image_url: imageUrl });
    }
    return { role: "user", content };
  }
  function buildQuestionContext(snapshot, imageCountOverride) {
    if (!snapshot) return "\u554F\u984C\u60C5\u5831: \u53D6\u5F97\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002";
    const lines = ["\u554F\u984C\u60C5\u5831:"];
    lines.push(`URL: ${snapshot.url}`);
    if (snapshot.id) lines.push(`ID: ${snapshot.id}`);
    if (snapshot.progressText) lines.push(`\u9032\u6357: ${snapshot.progressText}`);
    if (snapshot.pageRef) lines.push(`\u63B2\u8F09\u9801: ${snapshot.pageRef}`);
    if (snapshot.tags.length) lines.push(`\u30BF\u30B0: ${snapshot.tags.join(", ")}`);
    if (snapshot.questionText) lines.push(`\u554F\u984C\u6587: ${snapshot.questionText}`);
    if (snapshot.optionTexts.length) {
      const labels = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
      const options2 = snapshot.optionTexts.map((text, index) => {
        const label2 = labels[index] ?? `${index + 1}`;
        return `${label2}. ${text}`;
      });
      lines.push("\u9078\u629E\u80A2:");
      lines.push(...options2);
    }
    const imageCount = imageCountOverride ?? snapshot.imageUrls.length;
    if (imageCount) {
      lines.push(`\u753B\u50CF: ${imageCount}\u4EF6`);
    }
    return lines.join("\n");
  }
  async function loadSnapshotImages(snapshot) {
    const images = snapshot?.imageUrls ?? [];
    const results = [];
    for (const imageUrl of images) {
      const dataUrl = await loadImageAsDataUrl(imageUrl);
      if (dataUrl) results.push(dataUrl);
    }
    return results;
  }
  async function loadImageAsDataUrl(imageUrl) {
    try {
      const response = await fetch(imageUrl, { credentials: "include" });
      if (!response.ok) {
        console.warn("[QB_SUPPORT][chat-image]", {
          event: "fetch-failed",
          url: imageUrl,
          status: response.status
        });
        return null;
      }
      const blob = await response.blob();
      const maxBytes = 4 * 1024 * 1024;
      if (blob.size > maxBytes) {
        console.warn("[QB_SUPPORT][chat-image]", {
          event: "too-large",
          url: imageUrl,
          bytes: blob.size
        });
        return null;
      }
      return await blobToDataUrl(blob);
    } catch (error) {
      console.warn("[QB_SUPPORT][chat-image]", {
        event: "fetch-error",
        url: imageUrl,
        error: String(error)
      });
      return null;
    }
  }
  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error("FileReader failed"));
      reader.onload = () => resolve(String(reader.result ?? ""));
      reader.readAsDataURL(blob);
    });
  }
  function updateSnapshot(snapshot) {
    currentSnapshot = snapshot;
    if (chatQuestionId && snapshot.id && chatQuestionId !== snapshot.id) {
      resetChatHistory("\u554F\u984C\u304C\u5207\u308A\u66FF\u308F\u3063\u305F\u305F\u3081\u5C65\u6B74\u3092\u30EA\u30BB\u30C3\u30C8\u3057\u307E\u3057\u305F");
    }
    if (snapshot.id) chatQuestionId = snapshot.id;
  }
  function resetChatHistory(message = "\u554F\u984C\u304C\u5207\u308A\u66FF\u308F\u3063\u305F\u305F\u3081\u5C65\u6B74\u3092\u30EA\u30BB\u30C3\u30C8\u3057\u307E\u3057\u305F") {
    cancelActiveChatRequest();
    chatHistory = [];
    chatFallback = new ChatFallback();
    updateChatModelControls();
    chatLastResponseId = null;
    if (chatMessagesEl) chatMessagesEl.innerHTML = "";
    setChatStatus(message, false);
  }
  function cancelActiveChatRequest() {
    if (activeChatPort) {
      try {
        activeChatPort.disconnect();
      } catch {
      }
    }
    if (activeChatRequestId) {
      console.warn("[QB_SUPPORT][chat-stream]", {
        event: "cancel",
        requestId: activeChatRequestId
      });
    }
    activeChatPort = null;
    activeChatRequestId = null;
    chatRequestPending = false;
  }
  async function requestChatResponseStream(request, auth, onDelta) {
    if (!webext.runtime?.connect) {
      throw new Error("background\u63A5\u7D9A\u304C\u5229\u7528\u3067\u304D\u307E\u305B\u3093");
    }
    const port = webext.runtime.connect({ name: "qb-chat" });
    activeChatPort = port;
    console.debug("[QB_SUPPORT][chat-stream]", {
      event: "connect",
      requestId: request.requestId
    });
    return new Promise((resolve, reject) => {
      let text = "";
      let responseId = null;
      let usage = null;
      let finished = false;
      const cleanup = () => {
        if (activeChatPort === port) {
          activeChatPort = null;
        }
        port.onMessage.removeListener(onMessage);
        port.onDisconnect.removeListener(onDisconnect);
        try {
          port.disconnect();
        } catch {
        }
        window.clearTimeout(timeoutId);
      };
      const finish = (error) => {
        if (finished) return;
        finished = true;
        if (error) {
          console.warn("[QB_SUPPORT][chat-stream]", {
            event: "finish",
            requestId: request.requestId,
            error: error.message
          });
        } else {
          console.debug("[QB_SUPPORT][chat-stream]", {
            event: "finish",
            requestId: request.requestId,
            responseId,
            length: text.length
          });
        }
        cleanup();
        if (error) {
          reject(error);
          return;
        }
        resolve({ text, responseId, usage });
      };
      const onMessage = (message) => {
        if (!message || typeof message !== "object") return;
        const payload = message;
        if (payload.requestId !== request.requestId || !payload.type) return;
        console.debug("[QB_SUPPORT][chat-stream]", {
          event: "message",
          type: payload.type,
          requestId: payload.requestId
        });
        if (payload.type === "QB_CHAT_STREAM_DELTA") {
          const delta = typeof payload.delta === "string" ? payload.delta : "";
          if (!delta) return;
          text += delta;
          onDelta(delta);
          return;
        }
        if (payload.type === "QB_CHAT_STREAM_DONE") {
          responseId = typeof payload.responseId === "string" || payload.responseId === null ? payload.responseId : responseId;
          if (payload.usage && typeof payload.usage === "object") {
            usage = payload.usage;
          }
          finish(null);
          return;
        }
        if (payload.type === "QB_CHAT_STREAM_ERROR") {
          finish(payload.quota ? new ChatQuotaError(payload.error) : new Error(payload.error ?? "\u5FDC\u7B54\u306B\u5931\u6557\u3057\u307E\u3057\u305F"));
        }
      };
      const onDisconnect = () => {
        const lastError = webext.runtime?.lastError?.message;
        console.warn("[QB_SUPPORT][chat-stream]", {
          event: "disconnect",
          requestId: request.requestId,
          lastError
        });
        finish(
          new Error(
            lastError ? `background\u3068\u306E\u63A5\u7D9A\u304C\u5207\u308C\u307E\u3057\u305F: ${lastError}` : "background\u3068\u306E\u63A5\u7D9A\u304C\u5207\u308C\u307E\u3057\u305F"
          )
        );
      };
      const timeoutId = window.setTimeout(() => {
        finish(new Error("\u5FDC\u7B54\u304C\u30BF\u30A4\u30E0\u30A2\u30A6\u30C8\u3057\u307E\u3057\u305F"));
      }, 12e4);
      port.onMessage.addListener(onMessage);
      port.onDisconnect.addListener(onDisconnect);
      const apiKey = auth.mode === "apiKey" ? auth.apiKey ?? "" : "";
      const backendUrl = auth.mode === "backend" ? auth.backendUrl ?? "" : "";
      const authToken = auth.mode === "backend" ? auth.authToken ?? "" : "";
      try {
        port.postMessage({
          type: "QB_CHAT_STREAM_REQUEST",
          requestId: request.requestId,
          apiKey,
          backendUrl,
          authToken,
          model: request.model,
          input: request.input,
          instructions: request.instructions,
          previousResponseId: request.previousResponseId ?? null
        });
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }
  function setChatStatus(message, isError) {
    if (!chatStatusField) return;
    chatAuthPromptActive = false;
    chatStatusField.classList.remove("is-auth-prompt");
    chatStatusField.textContent = message;
    chatStatusField.classList.toggle("is-error", isError);
    if (message) {
      window.setTimeout(() => {
        if (chatStatusField?.textContent === message) {
          chatStatusField.textContent = "";
        }
      }, 2600);
    }
  }
  function isAuthPromptMessage(message) {
    return message.includes("\u30ED\u30B0\u30A4\u30F3") || message.includes("API\u30AD\u30FC\u3092\u8A2D\u5B9A") || message.includes("API\u30AD\u30FC\u3092\u6709\u52B9");
  }
  function showChatAuthPrompt(message) {
    if (!chatStatusField) return;
    chatStatusField.textContent = "";
    chatStatusField.classList.remove("is-error");
    chatStatusField.classList.add("is-auth-prompt");
    chatAuthPromptActive = true;
    const text = document.createElement("div");
    text.className = "qb-support-chat-status-text";
    text.textContent = message || "\u30ED\u30B0\u30A4\u30F3\u3057\u3066\u5229\u7528\u3092\u958B\u59CB\u3057\u3066\u304F\u3060\u3055\u3044\u3002";
    const actions = document.createElement("div");
    actions.className = "qb-support-chat-status-actions";
    const loginButton = document.createElement("button");
    loginButton.type = "button";
    loginButton.className = "qb-support-chat-auth-button";
    loginButton.textContent = "Google\u3067\u30ED\u30B0\u30A4\u30F3";
    applyButtonVariant(loginButton, "primary");
    loginButton.addEventListener("click", () => {
      void handleAuthSignIn();
    });
    actions.appendChild(loginButton);
    chatStatusField.appendChild(text);
    chatStatusField.appendChild(actions);
  }
  function applySettings() {
    if (!root || !panel) return;
    root.dataset.position = settings.position;
    panel.classList.toggle("is-hidden", !settings.enabled);
    if (launcher) {
      launcher.classList.toggle("is-disabled", settings.enabled);
      launcher.classList.toggle("is-hidden", settings.enabled);
      if (settings.shortcut) {
        launcher.dataset.shortcut = settings.shortcut;
      } else {
        launcher.removeAttribute("data-shortcut");
      }
    }
    toggleMarker(settings.debugEnabled);
    if (shortcutsToggle) shortcutsToggle.checked = settings.shortcutsEnabled;
    if (debugToggle) debugToggle.checked = settings.debugEnabled;
    if (searchToggle) searchToggle.checked = settings.searchVisible;
    if (noteToggle) noteToggle.checked = settings.noteVisible;
    if (pageAccentToggle) pageAccentToggle.checked = settings.pageAccentEnabled;
    if (navPrevInput) navPrevInput.value = settings.navPrevKey;
    if (navNextInput) navNextInput.value = settings.navNextKey;
    if (revealInput) revealInput.value = settings.revealKey;
    if (copyInput) copyInput.value = settings.copyKey;
    if (themeToggle) {
      const prefersDark = themeQuery?.matches ?? window.matchMedia("(prefers-color-scheme: dark)").matches;
      const isDark = settings.themePreference === "dark" || settings.themePreference === "system" && prefersDark;
      themeToggle.checked = isDark;
    }
    optionInputs.forEach((input, index) => {
      input.value = settings.optionKeys[index] ?? "";
    });
    syncTemplateSettingsUI();
    if (commonPromptInput) {
      commonPromptInput.value = settings.commonPrompt ?? "";
    }
    if (explanationLevelSelect) {
      explanationLevelSelect.value = settings.explanationLevel;
    }
    Object.entries(explanationPromptInputs).forEach(([key, input]) => {
      const prompt = settings.explanationPrompts?.[key];
      if (input && typeof prompt === "string") {
        input.value = prompt;
      }
    });
    applySidebarVisibility(settings.searchVisible, settings.noteVisible);
    applyChatSettings();
    applyTheme();
    updateChatTemplatesUI();
  }
  function syncTemplateSettingsUI() {
    if (!chatTemplateRows.length) return;
    const templates = settings.chatTemplates ?? [];
    const count = getTemplateCount();
    chatTemplateRows.forEach((row, index) => {
      const template = templates[index];
      row.enabled.checked = template?.enabled ?? false;
      row.label.value = template?.label ?? `\u30C6\u30F3\u30D7\u30EC${index + 1}`;
      row.shortcut.value = template?.shortcut ?? "";
      row.prompt.value = template?.prompt ?? "";
      row.container.style.display = index < count ? "block" : "none";
    });
    updateTemplateControls();
  }
  function refreshQuestionInfo() {
    const nextInfo = extractQuestionInfo(document, location.href);
    if (nextInfo) {
      if (!currentInfo || !isSameInfo(currentInfo, nextInfo)) {
        currentInfo = nextInfo;
        updateInfoPanel(nextInfo);
      }
    }
    const nextSnapshot = extractQuestionSnapshot(document, location.href);
    if (nextSnapshot) {
      updateSnapshot(nextSnapshot);
    } else if (currentSnapshot) {
      currentSnapshot = null;
    }
    if (window === window.top) {
      captureQuestionImageBaseSizes();
      void syncReflectionPanel("refresh");
      syncCopyButton();
    }
    updateHintQuickButton();
    scheduleContentThemeRepair();
  }
  function isUwCopyVisible() {
    const host = document.getElementById("uw-support-chat");
    const button = host?.shadowRoot?.querySelector("#copy-question");
    if (!host || !button || button.hidden) return false;
    const rect = button.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0 || rect.right <= 0 || rect.bottom <= 0) return false;
    if (rect.left >= window.innerWidth || rect.top >= window.innerHeight) return false;
    return [host, button].every((node) => {
      const style = window.getComputedStyle(node);
      return style.display !== "none" && style.visibility === "visible" && Number(style.opacity) > 0;
    });
  }
  var uwCopyVisible = false;
  function syncCopyButton() {
    uwCopyVisible = isUwCopyVisible();
    const question = uwCopyVisible ? null : readCopyQuestion(document);
    if (!question) {
      if (copyButton) copyButton.hidden = true;
      return;
    }
    if (!copyButton || !copyButton.isConnected) {
      copyButton = document.createElement("button");
      copyButton.type = "button";
      copyButton.className = "qb-support-copy-button";
      copyButton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/></svg>';
      copyButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        copyCurrentQuestion();
      });
      document.body.appendChild(copyButton);
    }
    const title = `${question.answered ? "\u554F\u984C\u3068\u89E3\u8AAC\u3092\u30B3\u30D4\u30FC" : "\u554F\u984C\u3092\u30B3\u30D4\u30FC"} ${settings.copyKey}`;
    copyButton.title = title;
    copyButton.setAttribute("aria-label", title);
    copyButton.hidden = false;
  }
  function copyCurrentQuestion() {
    const question = readCopyQuestion(document);
    if (!question) {
      showCopyToast("\u554F\u984C\u3092\u8AAD\u307F\u8FBC\u3081\u307E\u305B\u3093", false);
      return;
    }
    const text = copyText(question);
    const done = (ok) => showCopyToast(
      ok ? question.answered ? "\u554F\u984C\u3068\u89E3\u8AAC\u3092\u30B3\u30D4\u30FC\u3057\u307E\u3057\u305F" : "\u554F\u984C\u3092\u30B3\u30D4\u30FC\u3057\u307E\u3057\u305F" : "\u30B3\u30D4\u30FC\u3067\u304D\u307E\u305B\u3093",
      ok
    );
    const fallback = () => {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.className = "qb-support-copy-buffer";
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch {
      }
      area.remove();
      done(ok);
    };
    try {
      navigator.clipboard.writeText(text).then(() => done(true), fallback);
    } catch {
      fallback();
    }
  }
  function showCopyToast(message, ok) {
    document.querySelector(".qb-support-copy-toast")?.remove();
    const toast = document.createElement("div");
    toast.className = `qb-support-copy-toast${ok ? "" : " is-error"}`;
    toast.textContent = message;
    document.body.appendChild(toast);
    window.setTimeout(() => toast.remove(), 2400);
  }
  function captureQuestionImageBaseSizes() {
    const container = document.querySelector(".question-container");
    if (!container) return;
    const images = container.querySelectorAll("img");
    images.forEach((img) => {
      if (img.dataset.qbSupportBaseWidth) return;
      const record = () => {
        if (img.dataset.qbSupportBaseWidth) return;
        const rect = img.getBoundingClientRect();
        const width = Math.round(rect.width);
        if (width > 0) {
          img.dataset.qbSupportBaseWidth = String(width);
          img.style.setProperty("--qb-support-img-base-width", `${width}px`);
        }
      };
      if (img.complete) {
        record();
      } else {
        img.addEventListener("load", record, { once: true });
      }
    });
  }
  function startObservers() {
    const rootEl = root;
    const chatEl = chatRoot;
    const scheduleRefresh = debounce(() => {
      refreshQuestionInfo();
    }, 200);
    const observer = new MutationObserver((mutations) => {
      if (mutations.every((mutation) => {
        const target = mutation.target;
        if (rootEl && rootEl.contains(target)) return true;
        if (chatEl && chatEl.contains(target)) return true;
        const reflectionEl = document.getElementById(REFLECTION_CONTAINER_ID);
        if (reflectionEl && reflectionEl.contains(target)) return true;
        return false;
      })) {
        return;
      }
      scheduleRefresh();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });
    let lastUrl = location.href;
    window.setInterval(() => {
      if (window === window.top && isUwCopyVisible() !== uwCopyVisible) syncCopyButton();
      if (location.href !== lastUrl) {
        lastUrl = location.href;
        scheduleRefresh();
      }
    }, 500);
  }
  function getReflectionContext() {
    const moshi = extractMoshiReflectionData(document, location.href);
    if (moshi) {
      return {
        questionId: moshi.questionId,
        legacyQuestionId: moshi.legacyQuestionId,
        url: location.href,
        info: moshi.info,
        snapshot: moshi.snapshot
      };
    }
    const info = extractQuestionInfo(document, location.href);
    const snapshot = extractQuestionSnapshot(document, location.href);
    const questionId = getReflectionQuestionId(
      location.href,
      info?.id ?? snapshot?.id ?? currentInfo?.id
    );
    if (!questionId) return null;
    return {
      questionId,
      url: location.href,
      info: info ?? currentInfo,
      snapshot: snapshot ?? currentSnapshot
    };
  }
  function findPageTextElement(matches) {
    if (!document.body) return null;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node) {
      const text = (node.nodeValue ?? "").trim().replace(/\s+/g, " ");
      if (text && matches(text)) {
        const element = node.parentElement;
        if (element && !element.closest(
          `#${ROOT_ID}, #${REFLECTION_CONTAINER_ID}, [data-testid^="side-"]`
        ) && !element.closest("script, style, template")) {
          return element;
        }
      }
      node = walker.nextNode();
    }
    return null;
  }
  function getReflectionPlacement() {
    const moshiPlacement = getMoshiReflectionPlacement(document);
    if (moshiPlacement) return moshiPlacement;
    const legacyExplanation = document.querySelector(
      "#resultcontent, .resultcontent, .resultContent, .result-content"
    );
    if (legacyExplanation?.parentNode && (legacyExplanation.textContent ?? "").trim()) {
      return {
        parent: legacyExplanation.parentNode,
        before: legacyExplanation.nextSibling
      };
    }
    const explanationHeading = findPageTextElement((text) => text === "\u89E3\u8AAC");
    if (!explanationHeading) return null;
    const pageReference = findPageTextElement((text) => text.startsWith("[\u63B2\u8F09\u9801\uFF1A"));
    const footer = pageReference?.closest(".pb-32.pt-3");
    if (!footer?.parentNode) return null;
    return { parent: footer.parentNode, before: footer };
  }
  function normalizeReflectionStore(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const store = {};
    for (const [key, record] of Object.entries(value)) {
      if (!record || typeof record !== "object") continue;
      const candidate = record;
      if (typeof candidate.questionId !== "string") continue;
      if (typeof candidate.reflection !== "string") continue;
      store[key] = candidate;
    }
    return store;
  }
  async function loadReflectionStore() {
    const area = webext.storage?.local ?? getStorageArea(false);
    if (!area) return {};
    const stored = await storageGet(area, QB_REFLECTION_STORAGE_KEY);
    return normalizeReflectionStore(stored?.[QB_REFLECTION_STORAGE_KEY]);
  }
  async function loadReflectionRecord(questionId, onPreview) {
    const localRead = loadReflectionStore().then((store) => store[questionId] ?? null);
    if (!imagesInExtensionDb()) return localRead;
    const preview = (record) => {
      if (record) onPreview?.(record);
      return record;
    };
    const wait = (read) => onPreview ? read : withStepTimeout(read, 3e3, "\u632F\u308A\u8FD4\u308A\u306E\u8AAD\u307F\u51FA\u3057");
    const [local, page] = await Promise.allSettled([
      wait(localRead.then(preview)),
      wait(pageRecordGet(questionId, preview))
    ]);
    const fromLocal = local.status === "fulfilled" ? local.value : null;
    const fromPage = page.status === "fulfilled" ? page.value : null;
    if (fromPage && (!fromLocal || String(fromPage.updatedAt ?? "") >= String(fromLocal.updatedAt ?? ""))) return fromPage;
    if (fromLocal) return fromLocal;
    if (local.status === "rejected") throw local.reason;
    if (page.status === "rejected") throw page.reason;
    return null;
  }
  var relaySeq = 0;
  var relayWaiters = /* @__PURE__ */ new Map();
  window.addEventListener("message", (event) => {
    const data = event.data;
    if (event.source !== window || data?.type !== "uw-support:reflection-ack" || !data.id) return;
    const waiter = relayWaiters.get(data.id);
    if (waiter) {
      relayWaiters.delete(data.id);
      waiter(data);
    }
  });
  function relayToMini(type, payload, timeoutMs = 9e4) {
    const id = `qb${Date.now().toString(36)}${(relaySeq++).toString(36)}`;
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        relayWaiters.delete(id);
        resolve(null);
      }, timeoutMs);
      relayWaiters.set(id, (ack) => {
        window.clearTimeout(timer);
        resolve(ack);
      });
      window.postMessage({ type, v: 1, id, ...payload }, "/");
    });
  }
  function relayAvailable() {
    return new Promise((resolve) => {
      const onPong = (event) => {
        if (event.source === window && event.data?.type === "uw-support:relay-pong") {
          window.removeEventListener("message", onPong);
          window.clearTimeout(timer);
          resolve(true);
        }
      };
      const timer = window.setTimeout(() => {
        window.removeEventListener("message", onPong);
        resolve(false);
      }, 2e3);
      window.addEventListener("message", onPong);
      window.postMessage({ type: "qb-support:relay-ping" }, "/");
    });
  }
  async function relayRecord(record, backfill = false) {
    const ack = await relayToMini("qb-support:reflection", { questionId: record.questionId, record, backfill });
    if (!ack?.ok) return false;
    await relayMarkPut(`r:${record.questionId}`, String(record.updatedAt ?? "")).catch(() => void 0);
    return true;
  }
  async function relayImage(questionId, image, backfill = false) {
    if (!image.sha256 || !image.imageDataUrl) return false;
    const ack = await relayToMini("qb-support:reflection-image", {
      questionId,
      imageName: image.imageName,
      imageDataUrl: image.imageDataUrl,
      sha256: image.sha256,
      backfill
    });
    if (!ack?.ok || ack.sha256 !== image.sha256) return false;
    await relayMarkPut(`i:${questionId}|${image.imageName}`, image.sha256).catch(() => void 0);
    return true;
  }
  var backfillStarted = false;
  async function backfillToMini() {
    if (backfillStarted || !imagesInExtensionDb()) return;
    backfillStarted = true;
    if (!await relayAvailable()) {
      backfillStarted = false;
      return;
    }
    const pause = () => new Promise((resolve) => window.setTimeout(resolve, 700));
    const records = /* @__PURE__ */ new Map();
    let retry = false;
    const oldRecords = await withStepTimeout(loadReflectionStore(), 3e3, "\u65E7\u4FDD\u5B58\u5148\u306E\u672C\u6587").catch(() => {
      retry = true;
      return {};
    });
    for (const record of Object.values(oldRecords)) records.set(record.questionId, record);
    for (const [questionId, record] of await pageRecordsAll().catch(() => [])) {
      const held = records.get(questionId);
      if (!held || String(record.updatedAt ?? "") >= String(held.updatedAt ?? "")) records.set(questionId, record);
    }
    let sent = 0, failed = 0;
    for (const record of records.values()) {
      if (await relayMarkGet(`r:${record.questionId}`).catch(() => void 0) === String(record.updatedAt ?? "")) continue;
      if (await relayRecord(record, true)) sent++;
      else failed++;
      await pause();
    }
    const questions = /* @__PURE__ */ new Set([...records.keys(), ...(await pageImageStoreKeys().catch(() => [])).filter((key) => key.startsWith(QB_REFLECTION_IMAGE_STORAGE_PREFIX)).map((key) => key.slice(QB_REFLECTION_IMAGE_STORAGE_PREFIX.length))]);
    const area = webext.storage?.local ?? getStorageArea(false);
    for (const questionId of questions) {
      const images = await loadReflectionImageStore(questionId);
      const legacyKey = getReflectionImageStorageKey(questionId);
      let legacy2 = {};
      try {
        legacy2 = area ? normalizeReflectionImageStore((await withStepTimeout(storageGet(area, legacyKey), 3e3, "\u65E7\u4FDD\u5B58\u5148\u306E\u753B\u50CF"))?.[legacyKey]) : {};
      } catch {
        retry = true;
      }
      const moved = [];
      for (const stored of Object.values(images)) {
        let image = stored;
        if (!image.sha256) {
          try {
            image = { ...stored, sha256: await sha256Hex(pngDataUrlToBytes(stored.imageDataUrl)) };
          } catch {
            failed++;
            continue;
          }
        }
        let onMini = await relayMarkGet(`i:${questionId}|${image.imageName}`).catch(() => void 0) === image.sha256;
        if (!onMini) {
          onMini = await relayImage(questionId, image, true);
          if (onMini) sent++;
          else failed++;
          await pause();
        }
        if (onMini && legacy2[image.imageName]?.imageDataUrl === image.imageDataUrl) {
          try {
            await pageImagesPut(legacyKey, image.imageName, image);
            const check = normalizeReflectionImageStore(await pageImagesGet(legacyKey));
            if (check[image.imageName]?.sha256 === image.sha256 && check[image.imageName]?.imageDataUrl === image.imageDataUrl) moved.push(image.imageName);
          } catch {
          }
        }
      }
      if (moved.length && area) {
        const rest = Object.fromEntries(Object.entries(legacy2).filter(([name]) => !moved.includes(name)));
        await storageSet(area, { [legacyKey]: rest }).catch(() => void 0);
      }
    }
    console.log("[QB_SUPPORT][relay] backfill done", { sent, failed });
    if (failed || retry) backfillStarted = false;
  }
  async function loadReflectionDataForContext(context, onImages) {
    const [saved, savedImages] = await Promise.all([
      loadReflectionRecord(context.questionId),
      loadReflectionImageStore(context.questionId, onImages)
    ]);
    const liveQuestionCode = context.info?.id ?? context.snapshot?.id ?? null;
    const legacyQuestionId = context.legacyQuestionId;
    const verifiedLegacyRecord = legacyQuestionId ? VERIFIED_MOSHI_LEGACY_RECORDS[legacyQuestionId] : void 0;
    const isVerifiedLegacyOwner = Boolean(
      legacyQuestionId && legacyQuestionId !== context.questionId && verifiedLegacyRecord?.ownerQuestionId === context.questionId
    );
    const canonicalHasContent = Boolean(saved?.reflection.trim()) || Object.keys(savedImages).length > 0;
    if (canonicalHasContent) {
      if (legacyQuestionId && !isVerifiedLegacyOwner && saved) {
        const legacyImagePrefix = getLegacyMoshiReflectionImagePrefix(
          legacyQuestionId
        );
        const legacySaved = await loadReflectionRecord(legacyQuestionId);
        const contamination = detectMoshiLegacyContamination({
          reflection: saved.reflection,
          savedImageNames: Object.keys(savedImages),
          legacyReflection: legacySaved?.reflection,
          legacyImagePrefix,
          verifiedReflectionFragments: verifiedLegacyRecord?.reflectionFragments
        });
        if (contamination.shouldSuppress) {
          console.warn(
            "[QB_SUPPORT][reflection] suppressed misassigned legacy moshi data",
            {
              legacyQuestionId,
              questionId: context.questionId,
              questionCode: liveQuestionCode,
              ...contamination
            }
          );
          return [null, {}];
        }
      }
      return [saved, savedImages];
    }
    return [saved, savedImages];
  }
  function saveReflectionRecord(context, reflection, loaded, mirrorToLocal) {
    const operation = reflectionSaveChain.catch(() => void 0).then(async () => {
      const area = webext.storage?.local ?? getStorageArea(false);
      const ipad = imagesInExtensionDb();
      if (!area && !ipad) throw new Error("storage.local is unavailable");
      const store = ipad ? {} : await loadReflectionStore();
      const current2 = ipad ? await withStepTimeout(pageCurrentRecordGet(context.questionId), 3e3, "\u7AEF\u672B\u306E\u672C\u6587") : store[context.questionId];
      const existing = ipad && loaded && (!current2 || String(loaded.updatedAt) > String(current2.updatedAt)) ? loaded : current2;
      const record = buildReflectionRecord({
        questionId: context.questionId,
        url: context.url,
        reflection,
        info: context.info,
        snapshot: context.snapshot,
        existing
      });
      store[context.questionId] = record;
      if (ipad) {
        await withStepTimeout(pageRecordPut(context.questionId, record), 5e3, "\u632F\u308A\u8FD4\u308A\u306E\u4FDD\u5B58");
        void relayRecord(record);
        if (area && mirrorToLocal) {
          reflectionMirrorChain = reflectionMirrorChain.then(async () => {
            const mirror = await withStepTimeout(loadReflectionStore(), 3e3, "\u65E7\u4FDD\u5B58\u5148\u306E\u672C\u6587");
            mirror[context.questionId] = record;
            await withStepTimeout(storageSet(area, { [QB_REFLECTION_STORAGE_KEY]: pruneReflectionStore(mirror) }), 5e3, "storage.local");
          }).catch(() => void 0);
        }
      } else {
        await storageSet(area, {
          [QB_REFLECTION_STORAGE_KEY]: pruneReflectionStore(store)
        });
      }
      console.log("[QB_SUPPORT][reflection] saved", {
        questionId: context.questionId,
        questionCode: context.info?.id ?? context.snapshot?.id ?? null,
        length: reflection.length,
        pdfId: QB_REFLECTION_PDF_ID
      });
    });
    reflectionSaveChain = operation.catch(() => void 0);
    return operation;
  }
  function normalizeReflectionImageStore(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const store = {};
    for (const [key, record] of Object.entries(value)) {
      if (!record || typeof record !== "object") continue;
      const candidate = record;
      if (typeof candidate.questionId !== "string" || typeof candidate.imageName !== "string" || typeof candidate.imageDataUrl !== "string" || !candidate.imageDataUrl.startsWith("data:image/png;base64,")) {
        continue;
      }
      store[key] = candidate;
    }
    return store;
  }
  function imagesInExtensionDb() {
    return !(getManifest()?.permissions || []).includes("unlimitedStorage");
  }
  async function loadReflectionImageStore(questionId, onChange, onUnavailable) {
    const key = getReflectionImageStorageKey(questionId);
    const area = webext.storage?.local ?? getStorageArea(false);
    const localRead = area ? storageGet(area, key).then((stored) => normalizeReflectionImageStore(stored?.[key])) : Promise.resolve({});
    if (!imagesInExtensionDb()) return localRead.catch(() => ({}));
    const incomplete = () => onUnavailable?.();
    if (!area) incomplete();
    let old = {}, background = {}, page = {};
    let pageOk = false, pending = true;
    const merged = () => ({ ...old, ...background, ...page });
    const notify = () => onChange?.(merged(), {
      db: Object.keys(page).length + Object.keys(background).length,
      old: Object.keys(old).length,
      dbAnswered: pageOk,
      pending
    });
    const showPage = (images) => {
      page = normalizeReflectionImageStore(images);
      pageOk = true;
      notify();
    };
    const readLocalImages = withStepTimeout(localRead.then((images) => {
      old = images;
      notify();
    }), 3e3, "\u65E7\u4FDD\u5B58\u5148\u306E\u753B\u50CF");
    await Promise.all([
      readLocalImages.catch(incomplete),
      withStepTimeout(pageImagesGet(key, showPage, onUnavailable).then(showPage), 3e3, "\u753B\u50CF\u306E\u8AAD\u307F\u51FA\u3057").catch(incomplete),
      withStepTimeout(sendRuntimeMessage({ type: "QB_IMAGE_STORE_GET", key }).then((reply) => {
        if (reply?.ok) {
          background = normalizeReflectionImageStore(reply.store);
          notify();
        } else incomplete();
      }), 1500, "\u65E7\u62E1\u5F35\u306E\u753B\u50CF").catch(incomplete)
    ]);
    pending = false;
    notify();
    return merged();
  }
  function getReflectionImageName(marker) {
    const match = String(marker || "").match(
      /!\[\[(QB_[A-Za-z0-9_-]+_reflection_\d+\.png)(?:\|[^\]]*)?\]\]/
    );
    return match?.[1] ?? "";
  }
  function normalizeReflectionImageMarker(markerOrName) {
    const value = String(markerOrName || "").trim();
    const name = getReflectionImageName(value) || value.match(/^QB_[A-Za-z0-9_-]+_reflection_\d+\.png$/)?.[0] || "";
    return name ? `![[${name}]]` : "";
  }
  function getReflectionImageMap(images) {
    return new Map(
      Object.values(images).map((image) => [image.imageName, image])
    );
  }
  function openReflectionImageLightbox(dataUrl, filename) {
    if (!dataUrl.startsWith("data:image/")) return;
    const current2 = document.getElementById(
      REFLECTION_LIGHTBOX_ID
    );
    current2?.__qbSupportReflectionClose?.();
    const overlay = document.createElement("div");
    overlay.id = REFLECTION_LIGHTBOX_ID;
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-label", `${filename} \u306E\u62E1\u5927\u8868\u793A`);
    const inner = document.createElement("div");
    inner.className = "qb-support-reflection-lightbox-inner";
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "qb-support-reflection-lightbox-close";
    closeButton.textContent = "\xD7";
    closeButton.setAttribute("aria-label", "\u753B\u50CF\u30D7\u30EC\u30D3\u30E5\u30FC\u3092\u9589\u3058\u308B");
    const image = document.createElement("img");
    image.src = dataUrl;
    image.alt = filename;
    const caption = document.createElement("div");
    caption.className = "qb-support-reflection-lightbox-caption";
    caption.textContent = filename;
    const close = () => {
      document.removeEventListener("keydown", onKeyDown, true);
      overlay.remove();
    };
    const onKeyDown = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    overlay.__qbSupportReflectionClose = close;
    overlay.addEventListener("click", close);
    inner.addEventListener("click", (event) => event.stopPropagation());
    closeButton.addEventListener("click", close);
    document.addEventListener("keydown", onKeyDown, true);
    inner.appendChild(closeButton);
    inner.appendChild(image);
    inner.appendChild(caption);
    overlay.appendChild(inner);
    (document.body || document.documentElement).appendChild(overlay);
  }
  function setReflectionInlineImageSource(node, image) {
    const dataUrl = String(image.imageDataUrl || "");
    const filename = String(
      image.imageName || node.dataset.imageName || "reflection-image.png"
    );
    node.dataset.imageName = filename;
    node.title = filename;
    node.textContent = "";
    if (dataUrl.startsWith("data:image/")) {
      const preview = document.createElement("img");
      preview.src = dataUrl;
      preview.alt = filename;
      preview.title = filename;
      preview.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        openReflectionImageLightbox(dataUrl, filename);
      });
      node.appendChild(preview);
    } else {
      const placeholder = document.createElement("span");
      placeholder.className = "qb-support-reflection-inline-image-placeholder";
      placeholder.textContent = filename;
      node.appendChild(placeholder);
    }
    const caption = document.createElement("span");
    caption.className = "qb-support-reflection-inline-image-caption";
    caption.textContent = filename;
    node.appendChild(caption);
  }
  function createReflectionInlineImageNode(marker, image) {
    const imageName = image?.imageName || getReflectionImageName(marker) || "reflection-image.png";
    const node = document.createElement("span");
    node.className = "qb-support-reflection-inline-image";
    node.contentEditable = "false";
    node.dataset.marker = normalizeReflectionImageMarker(marker || imageName);
    node.dataset.imageName = imageName;
    setReflectionInlineImageSource(node, {
      ...image,
      imageName
    });
    return node;
  }
  var REFLECTION_INLINE_FORMATS = [
    { open: "<u>", close: "</u>", tagName: "u" },
    { open: "**", close: "**", tagName: "strong" },
    { open: "~~", close: "~~", tagName: "s" },
    { open: "*", close: "*", tagName: "em" }
  ];
  var REFLECTION_PICTURE = "!\\[\\[QB_[A-Za-z0-9_-]+_reflection_\\d+\\.png(?:\\|[^\\]]*)?\\]\\]";
  var REFLECTION_FORMAT_BREAK = new RegExp(`(\\n|${REFLECTION_PICTURE})`);
  var REFLECTION_WRAPPED_PICTURES = new RegExp(
    `^((?:<u>|~~|\\*)+)((?:${REFLECTION_PICTURE}[ \\t]*)+)\\n?[ \\t]*((?:</u>|~~|\\*)+)[ \\t]*$`,
    "gm"
  );
  var REFLECTION_LEFTOVER_CLOSERS = new RegExp(
    `^((?:${REFLECTION_PICTURE}[ \\t]*)+)\\n[ \\t]*(?:~~|\\*)*</u>(?:</u>|~~|\\*)*[ \\t]*$`,
    "gm"
  );
  function stripReflectionPictureMarks(source) {
    return source.replace(
      REFLECTION_WRAPPED_PICTURES,
      (full, open, pictures, close) => {
        const mirror = (open.match(/<u>|~~|\*/g) ?? []).reverse().map((mark) => mark === "<u>" ? "</u>" : mark).join("");
        return close === mirror ? pictures.trimEnd() : full;
      }
    ).replace(REFLECTION_LEFTOVER_CLOSERS, "$1");
  }
  function isReflectionFormatOpening(source, index, format) {
    if (format.open === "<u>") return true;
    const next = source[index + format.open.length];
    return Boolean(next && !/\s/.test(next));
  }
  function isReflectionFormatClosing(source, index, format) {
    if (format.close === "</u>") return true;
    const previous = source[index - 1];
    return Boolean(previous && !/\s/.test(previous));
  }
  function appendReflectionEditorInline(parent, source, createImageNode) {
    const parse = (start2, closingFormat) => {
      const fragment = document.createDocumentFragment();
      let index = start2;
      let textStart = start2;
      const appendTextThrough = (end) => {
        if (end > textStart) {
          fragment.appendChild(
            document.createTextNode(source.slice(textStart, end))
          );
        }
      };
      while (index < source.length) {
        if (closingFormat && source.startsWith(closingFormat.close, index) && isReflectionFormatClosing(source, index, closingFormat)) {
          appendTextThrough(index);
          return {
            fragment,
            index: index + closingFormat.close.length,
            closed: true
          };
        }
        const imageMatch = createImageNode ? source.slice(index).match(
          /^!\[\[(QB_[A-Za-z0-9_-]+_reflection_\d+\.png)(?:\|[^\]]*)?\]\]/
        ) : null;
        if (imageMatch) {
          appendTextThrough(index);
          const imageName = imageMatch[1];
          fragment.appendChild(
            createImageNode(`![[${imageName}]]`, imageName)
          );
          index += imageMatch[0].length;
          textStart = index;
          continue;
        }
        const openingFormat = REFLECTION_INLINE_FORMATS.find(
          (format) => source.startsWith(format.open, index) && isReflectionFormatOpening(source, index, format)
        );
        if (!openingFormat) {
          index += 1;
          continue;
        }
        const nested = parse(index + openingFormat.open.length, openingFormat);
        if (!nested.closed || !nested.fragment.hasChildNodes()) {
          appendTextThrough(index);
          fragment.appendChild(document.createTextNode(openingFormat.open));
          index += openingFormat.open.length;
          textStart = index;
          continue;
        }
        appendTextThrough(index);
        const element = document.createElement(openingFormat.tagName);
        element.appendChild(nested.fragment);
        fragment.appendChild(element);
        index = nested.index;
        textStart = index;
      }
      appendTextThrough(source.length);
      return { fragment, index: source.length, closed: closingFormat === null };
    };
    parent.appendChild(parse(0, null).fragment);
  }
  function parseReflectionMarkdownListLine(line) {
    const match = line.match(/^([ \t]*)([-+*]|\d+\.)[ \t]+(.*)$/);
    if (!match) return null;
    const indentColumns = Array.from(match[1]).reduce(
      (total, character) => total + (character === "	" ? 2 : 1),
      0
    );
    return {
      level: Math.floor(indentColumns / 2),
      listTag: /^\d+\.$/.test(match[2]) ? "OL" : "UL",
      content: match[3]
    };
  }
  function appendReflectionEditorMarkdown(editor, text, createImageNode) {
    const lines = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
    const listStack = [];
    for (const line of lines) {
      const parsed = parseReflectionMarkdownListLine(line);
      if (!parsed) {
        listStack.length = 0;
        const block = document.createElement("div");
        if (line) {
          appendReflectionEditorInline(block, line, createImageNode);
        } else {
          block.appendChild(document.createElement("br"));
        }
        editor.appendChild(block);
        continue;
      }
      const level = Math.min(parsed.level, listStack.length);
      while (listStack.length > level + 1) listStack.pop();
      if (listStack[level] && listStack[level].listTag !== parsed.listTag) {
        listStack.length = level;
      }
      if (!listStack[level]) {
        const list = document.createElement(
          parsed.listTag.toLowerCase()
        );
        const parent = level === 0 ? editor : listStack[level - 1]?.lastItem ?? editor;
        parent.appendChild(list);
        listStack[level] = {
          list,
          listTag: parsed.listTag,
          lastItem: null
        };
      }
      const item = document.createElement("li");
      if (parsed.content) {
        appendReflectionEditorInline(item, parsed.content, createImageNode);
      } else {
        item.appendChild(document.createElement("br"));
      }
      listStack[level].list.appendChild(item);
      listStack[level].lastItem = item;
      listStack.length = level + 1;
    }
  }
  function setReflectionEditorMarkdown(editor, markdown, images = {}) {
    editor.textContent = "";
    const source = stripReflectionPictureMarks(
      String(markdown || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n")
    );
    const imageMap = getReflectionImageMap(images);
    appendReflectionEditorMarkdown(
      editor,
      source,
      (marker, imageName) => createReflectionInlineImageNode(marker, imageMap.get(imageName))
    );
  }
  function serializeReflectionInlineNode(node, activeFormats = /* @__PURE__ */ new Set()) {
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || "";
    if (!(node instanceof Element)) return "";
    if (node.classList.contains("qb-support-reflection-inline-image")) {
      return normalizeReflectionImageMarker(
        node.dataset.marker || node.dataset.imageName || ""
      );
    }
    if (node.tagName === "BR") return "\n";
    const format = (() => {
      switch (node.tagName) {
        case "B":
        case "STRONG":
          return { key: "bold", open: "**", close: "**" };
        case "I":
        case "EM":
          return { key: "italic", open: "*", close: "*" };
        case "U":
          return { key: "underline", open: "<u>", close: "</u>" };
        case "S":
        case "STRIKE":
        case "DEL":
          return { key: "strike", open: "~~", close: "~~" };
        default:
          return null;
      }
    })();
    if (!format || activeFormats.has(format.key)) {
      return Array.from(node.childNodes).map((child) => serializeReflectionInlineNode(child, activeFormats)).join("");
    }
    const nextFormats = new Set(activeFormats);
    nextFormats.add(format.key);
    const inner = Array.from(node.childNodes).map((child) => serializeReflectionInlineNode(child, nextFormats)).join("");
    if (!REFLECTION_FORMAT_BREAK.test(inner)) {
      return inner.trim() ? `${format.open}${inner}${format.close}` : inner;
    }
    return inner.split(REFLECTION_FORMAT_BREAK).map((part, index) => {
      if (index % 2) return part;
      const [, before, text, after] = part.match(/^(\s*)([\s\S]*?)(\s*)$/);
      return text ? `${before}${format.open}${text}${format.close}${after}` : part;
    }).join("");
  }
  function serializeReflectionList(list, depth) {
    const ordered = list.tagName === "OL";
    const items = Array.from(list.children).filter(
      (child) => child.tagName === "LI"
    );
    return items.map((item, index) => {
      const nestedLists = [];
      let content = "";
      for (const child of Array.from(item.childNodes)) {
        if (child instanceof HTMLElement && (child.tagName === "UL" || child.tagName === "OL")) {
          nestedLists.push(child);
        } else {
          content += serializeReflectionInlineNode(child);
        }
      }
      const indent = "  ".repeat(depth);
      const prefix = ordered ? `${index + 1}. ` : "- ";
      const contentLines = content.replace(/\n+$/g, "").split("\n");
      let output = `${indent}${prefix}${contentLines[0] ?? ""}`;
      for (const continuation of contentLines.slice(1)) {
        output += `
${indent}  ${continuation}`;
      }
      for (const nested of nestedLists) {
        output += `
${serializeReflectionList(nested, depth + 1)}`;
      }
      return output;
    }).join("\n");
  }
  function serializeReflectionBlock(element) {
    let output = "";
    const appendBlock = (value) => {
      if (output && !output.endsWith("\n")) output += "\n";
      output += value;
      if (!output.endsWith("\n")) output += "\n";
    };
    for (const child of Array.from(element.childNodes)) {
      if (child instanceof HTMLElement && (child.tagName === "UL" || child.tagName === "OL")) {
        appendBlock(
          serializeReflectionList(child, 0)
        );
      } else if (child instanceof HTMLElement && (child.tagName === "DIV" || child.tagName === "P")) {
        appendBlock(serializeReflectionBlock(child));
      } else {
        output += serializeReflectionInlineNode(child);
      }
    }
    return output;
  }
  function getReflectionEditorText(editor) {
    return serializeReflectionBlock(editor).replace(/\u00a0/g, " ").replace(/[ \t]+\n/g, "\n").replace(/\n{4,}/g, "\n\n\n").trim();
  }
  function handleReflectionFormattingShortcut(editor, event) {
    if (!event.metaKey && !event.ctrlKey || event.altKey) return false;
    const key = event.key.toLowerCase();
    const command = key === "s" && event.shiftKey ? "strikeThrough" : !event.shiftKey ? {
      b: "bold",
      i: "italic",
      u: "underline"
    }[key] : void 0;
    if (!command) return false;
    event.preventDefault();
    event.stopPropagation();
    applyReflectionFormattingCommand(editor, command);
    return true;
  }
  var REFLECTION_FORMAT_CONTROLS = [
    { command: "bold", label: "B", shortcut: "\u2318B", description: "\u592A\u5B57" },
    { command: "italic", label: "I", shortcut: "\u2318I", description: "\u659C\u4F53" },
    { command: "underline", label: "U", shortcut: "\u2318U", description: "\u4E0B\u7DDA" },
    {
      command: "strikeThrough",
      label: "S",
      shortcut: "\u2318\u21E7S",
      description: "\u53D6\u308A\u6D88\u3057\u7DDA"
    },
    {
      command: "insertUnorderedList",
      label: "\u2022",
      shortcut: "- + Space",
      description: "\u7B87\u6761\u66F8\u304D"
    },
    {
      command: "insertOrderedList",
      label: "1.",
      shortcut: "1. + Space",
      description: "\u756A\u53F7\u4ED8\u304D\u30EA\u30B9\u30C8"
    }
  ];
  function applyReflectionFormattingCommand(editor, command) {
    editor.focus({ preventScroll: true });
    if (command === "insertUnorderedList" || command === "insertOrderedList") {
      const targetTag = command === "insertOrderedList" ? "OL" : "UL";
      const item = getReflectionSelectionListItem(editor);
      if (item) {
        const list = item.parentElement;
        if (list?.tagName === targetTag) {
          outdentReflectionListItem(item);
        } else if (list && (list.tagName === "UL" || list.tagName === "OL")) {
          const replacement = document.createElement(
            targetTag.toLowerCase()
          );
          while (list.firstChild) replacement.appendChild(list.firstChild);
          list.replaceWith(replacement);
          placeCaretInReflectionListItem(item);
        }
      } else {
        const range = getReflectionEditorSelectionRange(editor);
        if (range) {
          const startElement = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
          const block = startElement?.closest("div, p") ?? editor;
          if (block === editor || editor.contains(block)) {
            convertReflectionBlockToList(editor, block, targetTag);
          }
        }
      }
      editor.dispatchEvent(new InputEvent("input", { bubbles: true }));
      return;
    }
    document.execCommand(command, false);
    editor.dispatchEvent(new InputEvent("input", { bubbles: true }));
  }
  function getReflectionSelectionListItem(editor) {
    const range = getReflectionEditorSelectionRange(editor);
    if (!range) return null;
    const startElement = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    const item = startElement?.closest("li");
    return item && editor.contains(item) ? item : null;
  }
  function getReflectionCaretBlockPrefix(editor, range) {
    if (!range.collapsed) return null;
    const startElement = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
    const block = startElement?.closest("li, div, p") ?? editor;
    if (block instanceof HTMLLIElement || !editor.contains(block)) return null;
    const prefixRange = document.createRange();
    prefixRange.selectNodeContents(block);
    try {
      prefixRange.setEnd(range.startContainer, range.startOffset);
    } catch {
      return null;
    }
    return { text: prefixRange.toString(), range: prefixRange, block };
  }
  function placeCaretInReflectionListItem(item, atStart = false) {
    const selection = window.getSelection();
    if (!selection) return;
    const range = document.createRange();
    if (atStart) {
      range.setStart(item, 0);
    } else {
      const firstNestedList = Array.from(item.children).find(
        (child) => child.tagName === "UL" || child.tagName === "OL"
      );
      if (firstNestedList) {
        range.setStartBefore(firstNestedList);
      } else {
        range.selectNodeContents(item);
        range.collapse(false);
      }
    }
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  function convertReflectionBlockToList(editor, block, listTag) {
    const list = document.createElement(
      listTag.toLowerCase()
    );
    const item = document.createElement("li");
    while (block.firstChild) item.appendChild(block.firstChild);
    if (!item.hasChildNodes() || !item.textContent) {
      item.textContent = "";
      item.appendChild(document.createElement("br"));
    }
    list.appendChild(item);
    if (block === editor) {
      editor.textContent = "";
      editor.appendChild(list);
    } else {
      block.replaceWith(list);
    }
    placeCaretInReflectionListItem(item, true);
  }
  function convertReflectionMarkerBlockToList(editor, prefix, listTag) {
    prefix.range.deleteContents();
    convertReflectionBlockToList(editor, prefix.block, listTag);
  }
  function indentReflectionListItem(item) {
    const list = item.parentElement;
    const previousItem = item.previousElementSibling;
    if (!list || !previousItem || list.tagName === "LI") return false;
    const listTag = list.tagName === "OL" ? "OL" : "UL";
    let nestedList = Array.from(previousItem.children).reverse().find((child) => child.tagName === listTag);
    if (!nestedList) {
      nestedList = document.createElement(
        listTag.toLowerCase()
      );
      previousItem.appendChild(nestedList);
    }
    nestedList.appendChild(item);
    if (!list.children.length) list.remove();
    placeCaretInReflectionListItem(item);
    return true;
  }
  function outdentReflectionListItem(item) {
    const list = item.parentElement;
    if (!list || list.tagName !== "UL" && list.tagName !== "OL") return false;
    const parentItem = list.parentElement;
    if (parentItem?.tagName === "LI") {
      const ancestorList = parentItem.parentElement;
      if (!ancestorList) return false;
      ancestorList.insertBefore(item, parentItem.nextSibling);
      if (!list.children.length) list.remove();
      placeCaretInReflectionListItem(item);
      return true;
    }
    const listParent = list.parentNode;
    if (!listParent) return false;
    const siblings = Array.from(list.children);
    const itemIndex = siblings.indexOf(item);
    const beforeList = list.cloneNode(false);
    const afterList = list.cloneNode(false);
    siblings.slice(0, itemIndex).forEach((sibling) => beforeList.appendChild(sibling));
    siblings.slice(itemIndex + 1).forEach((sibling) => afterList.appendChild(sibling));
    const block = document.createElement("div");
    while (item.firstChild) block.appendChild(item.firstChild);
    if (!block.hasChildNodes()) block.appendChild(document.createElement("br"));
    if (beforeList.children.length) listParent.insertBefore(beforeList, list);
    listParent.insertBefore(block, list);
    if (afterList.children.length) listParent.insertBefore(afterList, list);
    list.remove();
    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(block);
      range.collapse(false);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    return true;
  }
  function handleReflectionListKeyDown(editor, event) {
    if (event.isComposing || event.metaKey || event.ctrlKey || event.altKey) {
      return false;
    }
    if (event.key === "Tab") {
      const item = getReflectionSelectionListItem(editor);
      if (!item) return false;
      event.preventDefault();
      event.stopPropagation();
      const changed = event.shiftKey ? outdentReflectionListItem(item) : indentReflectionListItem(item);
      if (changed) {
        editor.dispatchEvent(new InputEvent("input", { bubbles: true }));
      }
      return true;
    }
    if (event.key !== " " || event.shiftKey) return false;
    const range = getReflectionEditorSelectionRange(editor);
    if (!range || getReflectionSelectionListItem(editor)) return false;
    const prefix = getReflectionCaretBlockPrefix(editor, range);
    if (!prefix) return false;
    const marker = prefix.text;
    const command = /^[-+*]$/.test(marker) ? "insertUnorderedList" : /^\d+\.$/.test(marker) ? "insertOrderedList" : null;
    if (!command) return false;
    event.preventDefault();
    event.stopPropagation();
    editor.focus({ preventScroll: true });
    convertReflectionMarkerBlockToList(
      editor,
      prefix,
      command === "insertOrderedList" ? "OL" : "UL"
    );
    editor.dispatchEvent(new InputEvent("input", { bubbles: true }));
    return true;
  }
  function restoreReflectionEditorSelection(editor, range) {
    if (!range) return;
    if (!editor.contains(range.startContainer) && range.startContainer !== editor || !editor.contains(range.endContainer) && range.endContainer !== editor) {
      return;
    }
    const selection = window.getSelection();
    if (!selection) return;
    selection.removeAllRanges();
    selection.addRange(range);
  }
  function isReflectionFormatActive(editor, command) {
    if (!getReflectionEditorSelectionRange(editor)) return false;
    try {
      return document.queryCommandState(command);
    } catch {
      return false;
    }
  }
  function setReflectionEditorEmptyState(editor) {
    const hasImage = Boolean(
      editor.querySelector(".qb-support-reflection-inline-image")
    );
    editor.classList.toggle(
      "is-empty",
      !hasImage && !getReflectionEditorText(editor)
    );
  }
  function getReflectionEditorSelectionRange(editor) {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0) return null;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.startContainer) && range.startContainer !== editor) {
      return null;
    }
    if (!editor.contains(range.endContainer) && range.endContainer !== editor) {
      return null;
    }
    return range.cloneRange();
  }
  function placeCaretAfterNode(node) {
    const selection = window.getSelection();
    if (!selection || !node.parentNode) return;
    const range = document.createRange();
    range.setStartAfter(node);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }
  function insertReflectionInlineImage(editor, image, range) {
    const marker = normalizeReflectionImageMarker(image.imageName);
    const existing = Array.from(
      editor.querySelectorAll(
        ".qb-support-reflection-inline-image"
      )
    ).find((node2) => node2.dataset.marker === marker);
    if (existing) {
      setReflectionInlineImageSource(existing, image);
      placeCaretAfterNode(existing);
      return existing;
    }
    const node = createReflectionInlineImageNode(marker, image);
    const trailingSpace = document.createTextNode(" ");
    const canUseRange = range && (editor.contains(range.startContainer) || range.startContainer === editor) && (editor.contains(range.endContainer) || range.endContainer === editor);
    if (canUseRange) {
      range.deleteContents();
      range.insertNode(trailingSpace);
      range.insertNode(node);
    } else {
      if (editor.textContent || editor.querySelector(".qb-support-reflection-inline-image")) {
        editor.appendChild(document.createTextNode(" "));
      }
      editor.appendChild(node);
      editor.appendChild(trailingSpace);
    }
    setReflectionEditorEmptyState(editor);
    placeCaretAfterNode(trailingSpace);
    return node;
  }
  function looksLikeReflectionMarkdown(text) {
    return /\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|<u>[^<\n]+<\/u>|^\s*(?:[-*+]|\d+[.)])\s+\S|^#{1,6}\s+\S/m.test(text);
  }
  function insertReflectionMarkdown(editor, text, range) {
    const source = String(text || "").replace(/\r\n?/g, "\n").replace(/^#{1,6}\s+(.+?)\s*#*\s*$/gm, "**$1**").replace(/\n+$/, "");
    const holder = document.createElement("div");
    const oneLine = !source.includes("\n") && !parseReflectionMarkdownListLine(source);
    if (oneLine) appendReflectionEditorInline(holder, source);
    else appendReflectionEditorMarkdown(holder, source);
    const nodes = Array.from(holder.childNodes);
    if (!nodes.length) return;
    const fragment = document.createDocumentFragment();
    nodes.forEach((node) => fragment.appendChild(node));
    if (range && (editor.contains(range.startContainer) || range.startContainer === editor) && (editor.contains(range.endContainer) || range.endContainer === editor)) {
      range.deleteContents();
      range.insertNode(fragment);
    } else {
      editor.appendChild(fragment);
    }
    placeCaretAfterNode(nodes[nodes.length - 1]);
    editor.dispatchEvent(new InputEvent("input", { bubbles: true }));
  }
  function insertReflectionText(editor, text, range) {
    const node = document.createTextNode(text);
    if (range && (editor.contains(range.startContainer) || range.startContainer === editor) && (editor.contains(range.endContainer) || range.endContainer === editor)) {
      range.deleteContents();
      range.insertNode(node);
    } else {
      editor.appendChild(node);
    }
    placeCaretAfterNode(node);
    editor.dispatchEvent(new InputEvent("input", { bubbles: true }));
  }
  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : "");
      reader.onerror = () => reject(reader.error || new Error("\u753B\u50CF\u30D5\u30A1\u30A4\u30EB\u3092\u8AAD\u307F\u53D6\u308C\u307E\u305B\u3093\u3067\u3057\u305F"));
      reader.readAsDataURL(file);
    });
  }
  function withStepTimeout(promise, ms, step) {
    let timer = 0;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = window.setTimeout(() => reject(new Error(`${step}\u304C${Math.round(ms / 1e3)}\u79D2\u4EE5\u5185\u306B\u7D42\u308F\u308A\u307E\u305B\u3093\u3067\u3057\u305F`)), ms);
      })
    ]).finally(() => window.clearTimeout(timer));
  }
  var REFLECTION_IMAGE_MAX_SIDE = 2400;
  async function imageFileToPngDataUrl(file) {
    if (file.type && !file.type.startsWith("image/")) {
      throw new Error("\u753B\u50CF\u30D5\u30A1\u30A4\u30EB\u3067\u306F\u3042\u308A\u307E\u305B\u3093");
    }
    if (file.size > REFLECTION_IMAGE_MAX_BYTES) {
      throw new Error("\u753B\u50CF\u304C\u5927\u304D\u3059\u304E\u307E\u3059\uFF08\u4E0A\u965012MB\uFF09");
    }
    if (file.type === "image/png" && file.size <= 3 * 1024 * 1024) {
      const dataUrl = await readFileAsDataUrl(file);
      if (dataUrl.startsWith("data:image/png;base64,")) return dataUrl;
    }
    const objectUrl = URL.createObjectURL(file);
    try {
      const image = await new Promise((resolve, reject) => {
        const element = new Image();
        element.onload = () => resolve(element);
        element.onerror = () => reject(new Error("\u753B\u50CF\u3092\u30C7\u30B3\u30FC\u30C9\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F"));
        element.src = objectUrl;
      });
      const naturalWidth = image.naturalWidth || image.width;
      const naturalHeight = image.naturalHeight || image.height;
      if (!naturalWidth || !naturalHeight) throw new Error("\u753B\u50CF\u306E\u30B5\u30A4\u30BA\u304C\u4E0D\u6B63\u3067\u3059");
      const scale = Math.min(1, REFLECTION_IMAGE_MAX_SIDE / Math.max(naturalWidth, naturalHeight));
      const width = Math.max(1, Math.round(naturalWidth * scale));
      const height = Math.max(1, Math.round(naturalHeight * scale));
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      if (!context) throw new Error("PNG\u5909\u63DB\u3092\u5229\u7528\u3067\u304D\u307E\u305B\u3093");
      context.drawImage(image, 0, 0, width, height);
      const dataUrl = canvas.toDataURL("image/png");
      if (!dataUrl.startsWith("data:image/png;base64,") || dataUrl.length < 100) throw new Error("PNG\u5909\u63DB\u306B\u5931\u6557\u3057\u307E\u3057\u305F");
      const byteLength = pngDataUrlToBytes(dataUrl).byteLength;
      if (byteLength > REFLECTION_IMAGE_MAX_BYTES) {
        throw new Error("PNG\u5909\u63DB\u5F8C\u306E\u753B\u50CF\u304C\u5927\u304D\u3059\u304E\u307E\u3059\uFF08\u4E0A\u965012MB\uFF09");
      }
      return dataUrl;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }
  function pngDataUrlToBytes(dataUrl) {
    const prefix = "data:image/png;base64,";
    if (!dataUrl.startsWith(prefix)) {
      throw new Error("PNG data URL\u3067\u306F\u3042\u308A\u307E\u305B\u3093");
    }
    const binary = atob(dataUrl.slice(prefix.length));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }
  async function sha256Hex(bytes) {
    const data = bytes.buffer.slice(
      bytes.byteOffset,
      bytes.byteOffset + bytes.byteLength
    );
    const digest = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, "0")).join("");
  }
  function getReflectionImageBaseName(context) {
    const source = context.info?.id ?? context.snapshot?.id ?? context.questionId;
    const safe = String(source).replace(/[^A-Za-z0-9_-]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 96);
    return `QB_${safe || "question"}`;
  }
  async function saveReflectionImage(context, imageDataUrl) {
    const inDb = imagesInExtensionDb();
    const area = webext.storage?.local ?? getStorageArea(false);
    if (!inDb && !area) throw new Error("storage.local\u3092\u5229\u7528\u3067\u304D\u307E\u305B\u3093");
    const bytes = pngDataUrlToBytes(imageDataUrl);
    if (bytes.byteLength > REFLECTION_IMAGE_MAX_BYTES) {
      throw new Error("\u753B\u50CF\u304C\u5927\u304D\u3059\u304E\u307E\u3059\uFF08\u4E0A\u965012MB\uFF09");
    }
    const sha256 = await sha256Hex(bytes);
    const storageKey = getReflectionImageStorageKey(context.questionId);
    let allStoresAnswered = true;
    const store = inDb ? await loadReflectionImageStore(context.questionId, void 0, () => {
      allStoresAnswered = false;
    }) : normalizeReflectionImageStore((await storageGet(area, storageKey))?.[storageKey]);
    const duplicate = Object.values(store).find(
      (image) => image.sha256 === sha256
    );
    if (duplicate) return duplicate;
    const questionName = getReflectionImageBaseName(context);
    const baseName = allStoresAnswered ? questionName : `${questionName}_${sha256.slice(0, 20)}`;
    const indexes = Object.values(store).map(
      (image) => Number(
        image.imageName.match(
          new RegExp(`^${baseName}_reflection_(\\d+)\\.png$`)
        )?.[1] ?? 0
      )
    ).filter((value) => Number.isFinite(value));
    let index = (indexes.length ? Math.max(...indexes) : 0) + 1;
    const makeRecord = (imageName2) => ({
      schemaVersion: 1,
      source: "QB_support",
      questionId: context.questionId,
      questionCode: context.info?.id ?? context.snapshot?.id ?? null,
      imageName: imageName2,
      mimeType: "image/png",
      imageDataUrl,
      byteLength: bytes.byteLength,
      sha256,
      createdAt: (/* @__PURE__ */ new Date()).toISOString()
    });
    let imageName = `${baseName}_reflection_${index}.png`;
    let record = makeRecord(imageName);
    if (inDb) {
      for (let attempt = 0; ; attempt++) {
        try {
          await pageImagesPut(storageKey, imageName, record);
          break;
        } catch (error) {
          if (error?.message !== IMAGE_NAME_TAKEN || attempt >= 8) throw error;
          index += 1;
          imageName = `${baseName}_reflection_${index}.png`;
          record = makeRecord(imageName);
        }
      }
      void relayImage(context.questionId, record);
    } else {
      await storageSet(area, {
        [storageKey]: {
          ...store,
          [imageName]: record
        }
      });
    }
    const verified = inDb ? normalizeReflectionImageStore(await pageCurrentImagesGet(storageKey)) : await loadReflectionImageStore(context.questionId);
    if (verified[imageName]?.sha256 !== sha256 || verified[imageName]?.imageDataUrl !== imageDataUrl) {
      throw new Error("\u753B\u50CF\u306E\u4FDD\u5B58\u78BA\u8A8D\u306B\u5931\u6557\u3057\u307E\u3057\u305F");
    }
    return verified[imageName];
  }
  function imageFilesFromDataTransfer(dataTransfer) {
    const files = [];
    for (const item of Array.from(dataTransfer?.items ?? [])) {
      if (item.kind !== "file" || !item.type.startsWith("image/")) continue;
      const file = item.getAsFile();
      if (file) files.push(file);
    }
    if (files.length) return files;
    return Array.from(dataTransfer?.files ?? []).filter(
      (file) => file.type.startsWith("image/")
    );
  }
  async function imageFilesFromClipboardRead() {
    if (!navigator.clipboard?.read) return [];
    const items = await navigator.clipboard.read();
    const files = [];
    for (const item of items) {
      const imageType = item.types.find((type) => type.startsWith("image/"));
      if (!imageType) continue;
      const blob = await item.getType(imageType);
      const extension = imageType.split("/")[1] || "png";
      files.push(
        new File([blob], `pasted-reflection-image.${extension}`, {
          type: imageType
        })
      );
    }
    return files;
  }
  function getImageSourcesFromHtml(html) {
    if (!html) return [];
    const parsed = new DOMParser().parseFromString(html, "text/html");
    const sources = Array.from(parsed.querySelectorAll("img")).map((image) => image.getAttribute("src")?.trim() ?? "").map((source) => {
      if (/^(data:image\/|blob:)/i.test(source)) return source;
      try {
        const resolved = new URL(source, location.href).href;
        return /^https?:\/\//i.test(resolved) ? resolved : "";
      } catch {
        return "";
      }
    }).filter(Boolean);
    return Array.from(new Set(sources));
  }
  async function imageFileFromSource(source, filename) {
    const response = await fetch(source);
    if (!response.ok) {
      throw new Error(`\u753B\u50CF\u53D6\u5F97\u306B\u5931\u6557\u3057\u307E\u3057\u305F\uFF08HTTP ${response.status}\uFF09`);
    }
    const blob = await response.blob();
    if (!blob.type.startsWith("image/")) {
      throw new Error("\u30AF\u30EA\u30C3\u30D7\u30DC\u30FC\u30C9\u5185\u306EURL\u306F\u753B\u50CF\u3067\u306F\u3042\u308A\u307E\u305B\u3093");
    }
    return new File([blob], filename, { type: blob.type });
  }
  async function imageFilesFromHtml(html) {
    const sources = getImageSourcesFromHtml(html);
    if (!sources.length) return [];
    const results = await Promise.allSettled(
      sources.map(
        (source, index) => imageFileFromSource(source, `pasted-html-image-${index + 1}`)
      )
    );
    const files = results.flatMap(
      (result) => result.status === "fulfilled" ? [result.value] : []
    );
    if (files.length) return files;
    const failure = results.find(
      (result) => result.status === "rejected"
    );
    throw failure?.reason instanceof Error ? failure.reason : new Error("\u30AF\u30EA\u30C3\u30D7\u30DC\u30FC\u30C9\u5185\u306E\u753B\u50CFURL\u3092\u53D6\u5F97\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F");
  }
  function dataTransferMayContainImage(dataTransfer) {
    const types = Array.from(dataTransfer?.types ?? []);
    return types.includes("Files") || types.includes("text/uri-list") || types.includes("text/html") || Array.from(dataTransfer?.items ?? []).some(
      (item) => item.kind === "file" && item.type.startsWith("image/")
    );
  }
  async function imageFileFromDroppedUrl(dataTransfer) {
    let source = dataTransfer?.getData("text/uri-list").split("\n")[0].trim() ?? "";
    if (!source) {
      const html = dataTransfer?.getData("text/html") ?? "";
      if (html) {
        source = new DOMParser().parseFromString(html, "text/html").querySelector("img")?.src ?? "";
      }
    }
    if (!/^(data:image\/|https?:\/\/)/i.test(source)) return null;
    return imageFileFromSource(source, "dropped-reflection-image");
  }
  function showReflectionNotice(message, error = false) {
    document.getElementById("qb-support-reflection-notice")?.remove();
    const notice = document.createElement("div");
    notice.id = "qb-support-reflection-notice";
    notice.classList.toggle("is-error", error);
    notice.setAttribute("role", error ? "alert" : "status");
    notice.textContent = message;
    (document.body || document.documentElement).appendChild(notice);
    window.setTimeout(() => notice.remove(), error ? 8e3 : 3e3);
  }
  function buildReflectionPanel(context, saved, savedImages, mirrorToLocal = true) {
    const container = document.createElement("div");
    container.id = REFLECTION_CONTAINER_ID;
    container.dataset.questionId = context.questionId;
    const head = document.createElement("div");
    head.className = "qb-support-reflection-head";
    const title = document.createElement("div");
    title.className = "qb-support-reflection-title";
    title.textContent = "\u632F\u308A\u8FD4\u308A";
    const meta = document.createElement("div");
    meta.className = "qb-support-reflection-meta";
    const status = document.createElement("span");
    status.className = "qb-support-reflection-status";
    status.setAttribute("role", "status");
    meta.appendChild(status);
    head.appendChild(title);
    head.appendChild(meta);
    const editor = document.createElement("div");
    editor.className = "qb-support-reflection-editor";
    editor.contentEditable = "true";
    editor.dataset.placeholder = "\u3053\u306E\u554F\u984C\u306E\u6559\u8A13\u30FB\u9593\u9055\u3048\u305F\u7406\u7531\u3092\u30E1\u30E2\uFF08\u81EA\u52D5\u4FDD\u5B58\uFF09";
    editor.setAttribute("role", "textbox");
    editor.setAttribute("aria-label", "\u632F\u308A\u8FD4\u308A");
    editor.setAttribute("aria-multiline", "true");
    editor.setAttribute("spellcheck", "false");
    setReflectionEditorMarkdown(editor, saved?.reflection ?? "", savedImages);
    setReflectionEditorEmptyState(editor);
    const formatBar = document.createElement("div");
    formatBar.className = "qb-support-reflection-formatbar";
    formatBar.setAttribute("role", "toolbar");
    formatBar.setAttribute("aria-label", "\u6587\u5B57\u66F8\u5F0F");
    const formatButtons = /* @__PURE__ */ new Map();
    const updateFormatButtons = () => {
      for (const [command, button] of formatButtons) {
        button.setAttribute(
          "aria-pressed",
          String(isReflectionFormatActive(editor, command))
        );
      }
    };
    for (const control of REFLECTION_FORMAT_CONTROLS) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "qb-support-reflection-format";
      button.dataset.command = control.command;
      button.textContent = control.label;
      button.title = `${control.shortcut}\uFF1A${control.description}`;
      button.setAttribute("aria-label", button.title);
      button.setAttribute("aria-pressed", "false");
      let preservedRange = null;
      button.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        preservedRange = getReflectionEditorSelectionRange(editor);
      });
      button.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        restoreReflectionEditorSelection(editor, preservedRange);
        applyReflectionFormattingCommand(editor, control.command);
        updateFormatButtons();
      });
      formatButtons.set(control.command, button);
      formatBar.appendChild(button);
    }
    const actions = document.createElement("div");
    actions.className = "qb-support-reflection-actions";
    const attachInput = document.createElement("input");
    attachInput.type = "file";
    attachInput.accept = "image/*";
    attachInput.multiple = true;
    attachInput.hidden = true;
    const attachButton = document.createElement("button");
    attachButton.type = "button";
    attachButton.className = "qb-support-reflection-attach";
    attachButton.textContent = "\u753B\u50CF\u3092\u6DFB\u4ED8";
    actions.appendChild(attachInput);
    actions.appendChild(attachButton);
    const footer = document.createElement("div");
    footer.className = "qb-support-reflection-footer";
    footer.textContent = "\u554F\u984CID\u30FB\u554F\u984C\u6587\u30FB\u9078\u629E\u80A2\u30FB\u6DFB\u4ED8\u753B\u50CF\u3068\u3068\u3082\u306BAnki\u751F\u6210\u7528\u30C7\u30FC\u30BF\u3068\u3057\u3066\u4FDD\u5B58\u3057\u307E\u3059";
    let saveTimer = null;
    let lastSavedText = saved?.reflection ?? "";
    let attachmentChain = Promise.resolve();
    let pendingAttachmentCount = 0;
    let statusTimer = null;
    const setStatus2 = (message, error = false) => {
      if (!container.isConnected && message !== "\u4FDD\u5B58\u4E2D...") return;
      if (statusTimer !== null) {
        window.clearTimeout(statusTimer);
        statusTimer = null;
      }
      status.textContent = message;
      status.classList.toggle("is-error", error);
      if (!error && (message === "\u4FDD\u5B58\u6E08\u307F" || message === "\u753B\u50CF\u3092\u6DFB\u4ED8\u3057\u307E\u3057\u305F")) {
        statusTimer = window.setTimeout(() => {
          statusTimer = null;
          status.textContent = "";
        }, 1600);
      }
    };
    const persist = async (value) => {
      if (value === lastSavedText) {
        return;
      }
      try {
        await saveReflectionRecord(context, value, saved, mirrorToLocal);
        lastSavedText = value;
        setStatus2("\u4FDD\u5B58\u6E08\u307F");
      } catch (error) {
        console.warn("[QB_SUPPORT][reflection] save failed", {
          questionId: context.questionId,
          message: error instanceof Error ? error.message : String(error)
        });
        setStatus2("\u4FDD\u5B58\u5931\u6557", true);
        throw error;
      }
    };
    const flushNow = async () => {
      if (saveTimer !== null) {
        window.clearTimeout(saveTimer);
        saveTimer = null;
      }
      setReflectionEditorEmptyState(editor);
      await persist(getReflectionEditorText(editor));
    };
    const removeUnsupportedImages = () => {
      const unsupported = Array.from(editor.querySelectorAll("img")).filter(
        (image) => !image.closest(".qb-support-reflection-inline-image")
      );
      if (!unsupported.length) return false;
      unsupported.forEach((image) => image.remove());
      setStatus2("\u753B\u50CF\u6DFB\u4ED8\u5931\u6557", true);
      showReflectionNotice(
        "\u753B\u50CF\u3092\u4FDD\u5B58\u3067\u304D\u306A\u304B\u3063\u305F\u305F\u3081\u633F\u5165\u3092\u53D6\u308A\u6D88\u3057\u307E\u3057\u305F\u3002\u3082\u3046\u4E00\u5EA6\u300C\u753B\u50CF\u3092\u6DFB\u4ED8\u300D\u304B\u3089\u304A\u8A66\u3057\u304F\u3060\u3055\u3044\u3002",
        true
      );
      return true;
    };
    const scheduleSave = () => {
      if (removeUnsupportedImages()) return;
      setReflectionEditorEmptyState(editor);
      setStatus2("\u4FDD\u5B58\u4E2D...");
      if (saveTimer !== null) window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        saveTimer = null;
        void persist(getReflectionEditorText(editor)).catch(() => void 0);
      }, REFLECTION_SAVE_DEBOUNCE_MS);
    };
    const runAttachFiles = async (imageFiles, initialRange) => {
      let insertionRange = initialRange;
      const insertedNodes = [];
      setStatus2("\u753B\u50CF\u4FDD\u5B58\u4E2D...");
      try {
        setStatus2("\u753B\u50CF\u4FDD\u5B58\u4E2D...\uFF08\u672C\u6587\u3092\u4FDD\u5B58\uFF09");
        await withStepTimeout(flushNow(), 6e3, "\u672C\u6587\u306E\u4FDD\u5B58").catch((error) => {
          console.warn("[QB_SUPPORT][reflection] text flush before image failed", error?.message);
        });
        for (const file of imageFiles) {
          const liveBeforeSave = getReflectionContext();
          if (!container.isConnected || !liveBeforeSave || liveBeforeSave.questionId !== context.questionId) {
            throw new Error("\u753B\u50CF\u4FDD\u5B58\u524D\u306B\u554F\u984C\u304C\u5207\u308A\u66FF\u308F\u308A\u307E\u3057\u305F");
          }
          setStatus2("\u753B\u50CF\u4FDD\u5B58\u4E2D...\uFF08\u753B\u50CF\u3092\u5909\u63DB\uFF09");
          const imageDataUrl = await withStepTimeout(imageFileToPngDataUrl(file), 2e4, "\u753B\u50CF\u306E\u5909\u63DB");
          setStatus2("\u753B\u50CF\u4FDD\u5B58\u4E2D...\uFF08\u4FDD\u5B58\uFF09");
          const image = await withStepTimeout(saveReflectionImage(context, imageDataUrl), 2e4, "\u753B\u50CF\u306E\u4FDD\u5B58");
          const liveBeforeInsert = getReflectionContext();
          if (!container.isConnected || !liveBeforeInsert || liveBeforeInsert.questionId !== context.questionId) {
            const marker2 = normalizeReflectionImageMarker(image.imageName);
            const latest = getReflectionEditorText(editor);
            const nextValue = latest.includes(marker2) ? latest : `${latest}${latest ? "\n\n" : ""}${marker2}`;
            await saveReflectionRecord(context, nextValue, saved, mirrorToLocal);
            lastSavedText = nextValue;
            showReflectionNotice(
              "\u554F\u984C\u5207\u66FF\u524D\u306E\u632F\u308A\u8FD4\u308A\u3078\u753B\u50CF\u3092\u4FDD\u5B58\u3057\u307E\u3057\u305F\u3002",
              false
            );
            return;
          }
          const marker = normalizeReflectionImageMarker(image.imageName);
          const alreadyPresent = Array.from(
            editor.querySelectorAll(
              ".qb-support-reflection-inline-image"
            )
          ).some((node2) => node2.dataset.marker === marker);
          const node = insertReflectionInlineImage(
            editor,
            image,
            insertionRange
          );
          node.dataset.savedHere = "true";
          if (!alreadyPresent) insertedNodes.push(node);
          insertionRange = getReflectionEditorSelectionRange(editor);
          console.log("[QB_SUPPORT][reflection] image stored", {
            questionId: context.questionId,
            imageName: image.imageName,
            byteLength: image.byteLength,
            sha256: image.sha256
          });
        }
        setStatus2("\u753B\u50CF\u4FDD\u5B58\u4E2D...\uFF08\u672C\u6587\u306B\u5370\u3092\u4FDD\u5B58\uFF09");
        await withStepTimeout(flushNow(), 6e3, "\u672C\u6587\u306E\u4FDD\u5B58").catch((error) => {
          showReflectionNotice(`\u753B\u50CF\u306F\u4FDD\u5B58\u3057\u307E\u3057\u305F\u304C\u3001\u672C\u6587\u306E\u4FDD\u5B58\u306B\u5931\u6557\u3057\u307E\u3057\u305F: ${error?.message || error}`, true);
        });
        setStatus2("\u753B\u50CF\u3092\u6DFB\u4ED8\u3057\u307E\u3057\u305F");
      } catch (error) {
        insertedNodes.forEach((node) => node.remove());
        setReflectionEditorEmptyState(editor);
        const message = error instanceof Error ? error.message : String(error);
        console.warn("[QB_SUPPORT][reflection] image attach failed", {
          questionId: context.questionId,
          message
        });
        setStatus2("\u753B\u50CF\u6DFB\u4ED8\u5931\u6557", true);
        showReflectionNotice(`\u753B\u50CF\u6DFB\u4ED8\u306B\u5931\u6557\u3057\u307E\u3057\u305F: ${message}`, true);
        throw error;
      }
    };
    const attachFiles = (files, range = getReflectionEditorSelectionRange(editor)) => {
      const all2 = Array.from(files ?? []);
      const imageFiles = all2.filter((file) => file.type.startsWith("image/") || !file.type);
      if (!imageFiles.length) {
        if (all2.length) {
          setStatus2("\u753B\u50CF\u6DFB\u4ED8\u5931\u6557", true);
          showReflectionNotice(`\u753B\u50CF\u3068\u3057\u3066\u8AAD\u3081\u306A\u3044\u30D5\u30A1\u30A4\u30EB\u3067\u3059\uFF08${all2.map((file) => file.type || "\u7A2E\u985E\u4E0D\u660E").join(", ")}\uFF09`, true);
        }
        return Promise.resolve();
      }
      pendingAttachmentCount += 1;
      attachButton.disabled = true;
      attachmentChain = attachmentChain.catch(() => void 0).then(() => runAttachFiles(imageFiles, range)).finally(() => {
        pendingAttachmentCount -= 1;
        attachButton.disabled = pendingAttachmentCount > 0;
        attachInput.value = "";
      });
      return attachmentChain;
    };
    const handlePaste = (event) => {
      const eventFiles = imageFilesFromDataTransfer(event.clipboardData);
      if (eventFiles.length) {
        event.preventDefault();
        event.stopPropagation();
        void attachFiles(eventFiles).catch(() => void 0);
        return;
      }
      const types = Array.from(event.clipboardData?.types ?? []);
      const html = event.clipboardData?.getData("text/html") ?? "";
      const plainText = event.clipboardData?.getData("text/plain") ?? "";
      const htmlImageSources = getImageSourcesFromHtml(html);
      const mayContainAsyncImage = types.includes("Files") || htmlImageSources.length > 0;
      if (!mayContainAsyncImage) {
        if (plainText && looksLikeReflectionMarkdown(plainText)) {
          event.preventDefault();
          event.stopPropagation();
          insertReflectionMarkdown(editor, plainText, getReflectionEditorSelectionRange(editor));
        }
        return;
      }
      const range = getReflectionEditorSelectionRange(editor);
      event.preventDefault();
      event.stopPropagation();
      void (async () => {
        let htmlFailure = null;
        if (htmlImageSources.length) {
          try {
            const htmlFiles = await imageFilesFromHtml(html);
            if (htmlFiles.length) return attachFiles(htmlFiles, range);
          } catch (error) {
            htmlFailure = error;
          }
        }
        try {
          const files = await imageFilesFromClipboardRead();
          if (files.length) return attachFiles(files, range);
        } catch (error) {
          if (!htmlFailure) htmlFailure = error;
        }
        if (plainText) {
          insertReflectionText(editor, plainText, range);
          return;
        }
        throw htmlFailure instanceof Error ? htmlFailure : new Error("\u30AF\u30EA\u30C3\u30D7\u30DC\u30FC\u30C9\u304B\u3089\u753B\u50CF\u30C7\u30FC\u30BF\u3092\u53D6\u5F97\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F");
      })().catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        console.warn("[QB_SUPPORT][reflection] clipboard image read failed", {
          questionId: context.questionId,
          types,
          htmlImageCount: htmlImageSources.length,
          message
        });
        setStatus2("\u753B\u50CF\u6DFB\u4ED8\u5931\u6557", true);
        showReflectionNotice(`\u753B\u50CF\u6DFB\u4ED8\u306B\u5931\u6557\u3057\u307E\u3057\u305F: ${message}`, true);
      });
    };
    editor.addEventListener("input", scheduleSave);
    editor.addEventListener("input", updateFormatButtons);
    editor.addEventListener("focus", updateFormatButtons);
    editor.addEventListener("mouseup", updateFormatButtons);
    editor.addEventListener("keyup", updateFormatButtons);
    editor.addEventListener("blur", () => {
      void flushNow().catch(() => void 0);
    });
    editor.addEventListener(
      "keydown",
      (event) => {
        if (handleReflectionFormattingShortcut(editor, event)) return;
        handleReflectionListKeyDown(editor, event);
      },
      true
    );
    ["keydown", "keypress", "keyup"].forEach((type) => {
      editor.addEventListener(type, (event) => event.stopPropagation(), true);
    });
    editor.addEventListener("paste", handlePaste, true);
    attachButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      attachInput.click();
    });
    attachInput.addEventListener("change", () => {
      void attachFiles(attachInput.files).catch(() => void 0);
    });
    container.addEventListener("dragover", (event) => {
      if (!dataTransferMayContainImage(event.dataTransfer)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
      container.classList.add("is-drag-over");
    });
    container.addEventListener("dragleave", () => {
      container.classList.remove("is-drag-over");
    });
    container.addEventListener("drop", (event) => {
      const files = imageFilesFromDataTransfer(event.dataTransfer);
      if (!files.length && !dataTransferMayContainImage(event.dataTransfer)) return;
      event.preventDefault();
      event.stopPropagation();
      container.classList.remove("is-drag-over");
      const range = getReflectionEditorSelectionRange(editor);
      if (files.length) {
        void attachFiles(files, range).catch(() => void 0);
        return;
      }
      void imageFileFromDroppedUrl(event.dataTransfer).then((file) => {
        if (!file) throw new Error("\u30C9\u30ED\u30C3\u30D7\u3055\u308C\u305F\u753B\u50CF\u3092\u53D6\u5F97\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F");
        return attachFiles([file], range);
      }).catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        setStatus2("\u753B\u50CF\u6DFB\u4ED8\u5931\u6557", true);
        showReflectionNotice(`\u753B\u50CF\u6DFB\u4ED8\u306B\u5931\u6557\u3057\u307E\u3057\u305F: ${message}`, true);
      });
    });
    container.appendChild(head);
    container.appendChild(formatBar);
    container.appendChild(editor);
    container.appendChild(actions);
    container.appendChild(footer);
    container.__qbSupportReflectionFlushNow = flushNow;
    return container;
  }
  function removeReflectionPanel(reason) {
    const container = document.getElementById(
      REFLECTION_CONTAINER_ID
    );
    if (!container) return;
    void container.__qbSupportReflectionFlushNow?.().catch(() => void 0);
    const lightbox = document.getElementById(
      REFLECTION_LIGHTBOX_ID
    );
    lightbox?.__qbSupportReflectionClose?.();
    container.remove();
    console.log("[QB_SUPPORT][reflection] removed", {
      reason,
      questionId: container.dataset.questionId ?? null
    });
  }
  function updateReflectionThumbnails(panel2, images) {
    for (const node of Array.from(panel2.querySelectorAll(".qb-support-reflection-inline-image"))) {
      const image = images[node.dataset.imageName ?? ""];
      if (image && !node.dataset.savedHere && node.querySelector("img")?.getAttribute("src") !== image.imageDataUrl) {
        setReflectionInlineImageSource(node, image);
      }
    }
  }
  function updateReflectionImageFooter(panel2, sources) {
    var _a;
    const footer = panel2.querySelector(".qb-support-reflection-footer");
    if (!footer || !sources) return;
    (_a = footer.dataset).label ?? (_a.label = footer.textContent ?? "");
    footer.textContent = footer.dataset.label + (sources.dbAnswered ? `\uFF08\u753B\u50CF: \u65B0\u3057\u3044\u4FDD\u5B58\u5148 ${sources.db}\u679A\u30FB\u5143\u306E\u4FDD\u5B58\u5148 ${sources.old}\u679A\uFF09` : `\uFF08\u753B\u50CF: \u65B0\u3057\u3044\u4FDD\u5B58\u5148${sources.pending ? "\u3092\u78BA\u8A8D\u4E2D" : "\u304C\u5FDC\u7B54\u3057\u307E\u305B\u3093"}\u30FB\u5143\u306E\u4FDD\u5B58\u5148 ${sources.old}\u679A\uFF09`);
  }
  async function syncReflectionPanel(reason) {
    if (window !== window.top || !isQbHost() && !isMoshiHost2()) return;
    const context = getReflectionContext();
    const placement = getReflectionPlacement();
    const existing = document.getElementById(
      REFLECTION_CONTAINER_ID
    );
    if (!context || !placement) {
      if (existing) removeReflectionPanel("explanation-unavailable");
      return;
    }
    if (existing?.isConnected && existing.dataset.questionId === context.questionId) {
      return;
    }
    if (reflectionRenderQuestionId === context.questionId) return;
    if (existing) removeReflectionPanel("question-changed");
    reflectionRenderQuestionId = context.questionId;
    try {
      let panel2 = null;
      let images = {};
      let sources = null;
      const onImages = (available, counts) => {
        images = available;
        sources = counts;
        if (panel2?.isConnected) {
          updateReflectionThumbnails(panel2, images);
          updateReflectionImageFooter(panel2, counts);
        }
      };
      let saved;
      let mirrorToLocal = true;
      if (imagesInExtensionDb() && !context.legacyQuestionId) {
        const preview = document.createElement("div");
        preview.id = REFLECTION_CONTAINER_ID;
        preview.dataset.questionId = context.questionId;
        preview.setAttribute("aria-busy", "true");
        const status = document.createElement("div");
        status.className = "qb-support-reflection-head";
        status.textContent = "\u632F\u308A\u8FD4\u308A\u3092\u8AAD\u307F\u8FBC\u307F\u4E2D\u2026";
        const body = document.createElement("div");
        body.className = "qb-support-reflection-editor";
        preview.append(status, body);
        placement.parent.insertBefore(preview, placement.before);
        panel2 = preview;
        let previewRecord = null;
        void loadReflectionImageStore(context.questionId, onImages).catch(() => void 0);
        let useDisplayed;
        const editDisplayed = new Promise((resolve) => {
          useDisplayed = resolve;
        });
        const slow = window.setTimeout(() => {
          if (!preview.isConnected) return;
          status.textContent = "\u3059\u3079\u3066\u306E\u4FDD\u5B58\u5148\u306E\u672C\u6587\u3092\u307E\u3060\u78BA\u8A8D\u3067\u304D\u3066\u3044\u307E\u305B\u3093\u3002";
          const edit = document.createElement("button");
          edit.textContent = "\u8868\u793A\u4E2D\u306E\u5185\u5BB9\u3067\u7DE8\u96C6";
          edit.onclick = () => {
            mirrorToLocal = false;
            useDisplayed(previewRecord);
          };
          status.appendChild(edit);
        }, 3e3);
        try {
          const reconciled = loadReflectionRecord(context.questionId, (record) => {
            if (!preview.isConnected || previewRecord && String(previewRecord.updatedAt) > String(record.updatedAt)) return;
            if (previewRecord?.reflection !== record.reflection) setReflectionEditorMarkdown(body, record.reflection, images);
            previewRecord = record;
          });
          saved = await Promise.race([reconciled, editDisplayed]);
        } catch {
          if (preview.isConnected) {
            status.textContent = "\u4FDD\u5B58\u3057\u305F\u632F\u308A\u8FD4\u308A\u3092\u78BA\u8A8D\u3067\u304D\u307E\u305B\u3093\u3002";
            const retry = document.createElement("button");
            retry.textContent = "\u518D\u8AAD\u307F\u8FBC\u307F";
            retry.onclick = () => {
              preview.remove();
              void syncReflectionPanel("retry");
            };
            status.appendChild(retry);
          }
          return;
        } finally {
          window.clearTimeout(slow);
        }
        if (!preview.isConnected) return;
        preview.remove();
      } else {
        [saved, images] = await loadReflectionDataForContext(context, (_images, counts) => {
          sources = counts;
        });
      }
      const liveContext = getReflectionContext();
      const livePlacement = getReflectionPlacement();
      if (!liveContext || liveContext.questionId !== context.questionId || !livePlacement) return;
      const current2 = document.getElementById(REFLECTION_CONTAINER_ID);
      if (current2?.dataset.questionId === context.questionId) return;
      if (current2) removeReflectionPanel("replace-stale-panel");
      const container = buildReflectionPanel(liveContext, saved, images, mirrorToLocal);
      panel2 = container;
      updateReflectionImageFooter(panel2, sources);
      livePlacement.parent.insertBefore(container, livePlacement.before);
      if (imagesInExtensionDb()) window.setTimeout(() => void backfillToMini().catch(() => {
        backfillStarted = false;
      }), 8e3);
      console.log("[QB_SUPPORT][reflection] rendered", {
        reason,
        questionId: context.questionId,
        hasSavedText: Boolean(saved?.reflection),
        pdfId: QB_REFLECTION_PDF_ID
      });
    } catch (error) {
      console.warn("[QB_SUPPORT][reflection] render failed", {
        reason,
        questionId: context.questionId,
        message: error instanceof Error ? error.message : String(error)
      });
    } finally {
      if (reflectionRenderQuestionId === context.questionId) {
        reflectionRenderQuestionId = null;
      }
    }
  }
  function attachEventHandlers() {
    const trackHintDraftSource = (event) => {
      const target = event.target;
      if (!isEligibleHintDraftSource(target)) return;
      lastHintDraftSource = target;
    };
    document.addEventListener("focusin", trackHintDraftSource, true);
    document.addEventListener("input", trackHintDraftSource, true);
    window.addEventListener(
      "keydown",
      (event) => {
        const debug = settings.debugEnabled;
        const shouldLogKey = isTargetKey(event);
        if (shouldLogKey) {
          console.log("[QB_SUPPORT][key-capture]", JSON.stringify({
            key: event.key,
            code: event.code,
            composing: event.isComposing,
            url: location.href,
            frame: window === window.top ? "top" : "iframe",
            active: document.hasFocus(),
            activeEl: document.activeElement?.tagName ?? null,
            modifiers: {
              meta: event.metaKey,
              ctrl: event.ctrlKey,
              alt: event.altKey,
              shift: event.shiftKey
            }
          }));
        }
        if (debug) {
          console.debug("[QB_SUPPORT][key]", {
            key: event.key,
            composing: event.isComposing,
            activeTag: document.activeElement?.tagName ?? null,
            targetTag: event.target instanceof HTMLElement ? event.target.tagName : null,
            pageReady: isQuestionPage(),
            shortcutsEnabled: settings.shortcutsEnabled
          });
        }
        if (!settings.shortcutsEnabled) return;
        const isTyping = isTypingTarget(event.target) || isTypingTarget(document.activeElement) || isTypingDeep(event);
        if (event.isComposing && isTyping) return;
        const eventBaseKey = getEventBaseKey(event);
        const key = normalizeKey(event.key);
        const navPrevMatch = isShortcutMatch(event, settings.navPrevKey) || isShortcutMatch(event, defaultSettings.navPrevKey);
        const navNextMatch = isShortcutMatch(event, settings.navNextKey) || isShortcutMatch(event, defaultSettings.navNextKey);
        const isNavKey = navPrevMatch || navNextMatch;
        const navBaseKey = isNavKey ? eventBaseKey : "";
        const optionIndex = settings.optionKeys.findIndex(
          (shortcut) => isShortcutMatch(event, shortcut) || isPlainShortcutMatch(event, shortcut, eventBaseKey)
        );
        const isOptionKey = optionIndex >= 0;
        const optionBaseKey = isOptionKey && settings.optionKeys[optionIndex] ? getShortcutBaseKey(settings.optionKeys[optionIndex]) : "";
        const templateShortcut = getChatTemplateShortcut(event);
        if (templateShortcut && window === window.top && (!isTyping || event.ctrlKey)) {
          consumeShortcutEvent(event);
          void sendTemplateMessage(templateShortcut);
          return;
        }
        if (CHAT_ENABLED && isShortcutMatch(event, CHAT_INPUT_TOGGLE_SHORTCUT) && window === window.top) {
          consumeShortcutEvent(event);
          toggleChatInputFocus();
          return;
        }
        if (isTyping) return;
        if (CHAT_ENABLED && isShortcutMatch(event, CHAT_NEW_SHORTCUT) && window === window.top) {
          consumeShortcutEvent(event);
          resetChatHistory("\u4F1A\u8A71\u3092\u30EA\u30BB\u30C3\u30C8\u3057\u307E\u3057\u305F");
          void saveSettings({ ...settings, chatOpen: true });
          return;
        }
        if (CHAT_ENABLED && isShortcutMatch(event, "Ctrl+S") && window === window.top) {
          consumeShortcutEvent(event);
          if (!chatSettingsPanel) {
            ensureChatUI();
          }
          if (!settings.chatOpen) {
            void saveSettings({ ...settings, chatOpen: true }).then(() => {
              toggleChatSettings(true);
            });
          } else {
            toggleChatSettings();
          }
          return;
        }
        if (!isQuestionPage()) {
          if (shouldLogKey) {
            console.log("[QB_SUPPORT][frame-skip]", JSON.stringify({
              key: event.key,
              url: location.href,
              frame: window === window.top ? "top" : "iframe",
              reason: "no-question-container",
              diagnostics: getQuestionPageDiagnostics()
            }));
          }
          return;
        }
        if (CHAT_ENABLED && !event.repeat && isShortcutMatch(event, CHAT_TOGGLE_SHORTCUT) && window === window.top) {
          consumeShortcutEvent(event);
          void saveSettings({ ...settings, chatOpen: !settings.chatOpen });
          return;
        }
        if (window === window.top && !event.repeat && (isShortcutMatch(event, settings.copyKey) || isPlainShortcutMatch(event, settings.copyKey, eventBaseKey))) {
          consumeShortcutEvent(event);
          copyCurrentQuestion();
          return;
        }
        if (isShortcutMatch(event, settings.shortcut)) {
          consumeShortcutEvent(event);
          if (debug) {
            console.debug("[QB_SUPPORT][toggle]", {
              prevented: true,
              target: describeElement(event.target instanceof HTMLElement ? event.target : null)
            });
          }
          const next = !settings.enabled;
          if (next) {
            void saveSettings({ ...settings, enabled: true });
          } else {
            void closeSettingsPanel();
          }
          return;
        }
        const revealMatch = isShortcutMatch(event, settings.revealKey) || isPlainShortcutMatch(event, settings.revealKey, eventBaseKey) || isShortcutMatch(event, defaultSettings.revealKey) || isPlainShortcutMatch(event, defaultSettings.revealKey, eventBaseKey);
        if (hasModifier(event) && !isNavKey && !isOptionKey && !revealMatch) {
          if (shouldLogKey) {
            console.log("[QB_SUPPORT][key-skip]", {
              key: event.key,
              reason: "modifier",
              url: location.href,
              frame: window === window.top ? "top" : "iframe"
            });
          }
          return;
        }
        if (isNavKey && navBaseKey) {
          if (window === window.top) {
            sendAction({
              action: "nav",
              key: navBaseKey.toLowerCase()
            }, event);
            return;
          }
          const target = getNavigationTarget(
            document,
            navNextMatch ? "next" : "prev"
          );
          if (shouldLogKey) {
            console.log("[QB_SUPPORT][nav-target]", {
              key: navBaseKey,
              target: describeElement(target),
              meta: describeElementMeta(target),
              url: location.href,
              frame: window === window.top ? "top" : "iframe"
            });
          }
          if (debug) {
            console.debug("[QB_SUPPORT][nav]", {
              key: navBaseKey,
              target: describeElement(target)
            });
          }
          if (!target) return;
          event.preventDefault();
          event.stopPropagation();
          const beforeUrl = location.href;
          clickWithFallback(target, { tag: "nav", logAlways: shouldLogKey });
          if (shouldLogKey) {
            window.setTimeout(() => {
              console.log("[QB_SUPPORT][nav-effect]", {
                key: navBaseKey,
                beforeUrl,
                afterUrl: location.href,
                changed: location.href !== beforeUrl,
                frame: window === window.top ? "top" : "iframe"
              });
            }, 200);
          }
          return;
        }
        if (isOptionKey && optionBaseKey) {
          const index = optionIndex;
          if (window === window.top) {
            sendAction(
              {
                action: "option",
                key: optionBaseKey.toLowerCase(),
                index
              },
              event
            );
            return;
          }
          const options2 = getOptionElements(document);
          if (options2.length <= index) return;
          const clickable = getClickableOptionElement(options2[index]);
          if (shouldLogKey) {
            console.log("[QB_SUPPORT][option-target]", {
              key: optionBaseKey,
              index,
              optionCount: options2.length,
              target: describeElement(clickable),
              meta: describeElementMeta(clickable),
              url: location.href,
              frame: window === window.top ? "top" : "iframe"
            });
          }
          if (debug) {
            console.debug("[QB_SUPPORT][option]", {
              key: optionBaseKey,
              index,
              optionCount: options2.length,
              target: describeElement(clickable)
            });
          }
          if (!clickable) return;
          event.preventDefault();
          event.stopPropagation();
          const beforeState = getOptionState(options2[index]);
          clickWithFallback(clickable, { tag: "option", logAlways: shouldLogKey });
          if (shouldLogKey) {
            window.setTimeout(() => {
              const afterState = getOptionState(options2[index]);
              console.log("[QB_SUPPORT][option-effect]", {
                key: optionBaseKey,
                before: beforeState,
                after: afterState,
                changed: !isSameOptionState(beforeState, afterState),
                frame: window === window.top ? "top" : "iframe"
              });
            }, 120);
          }
          return;
        }
        if (revealMatch) {
          if (window === window.top) {
            sendAction(
              {
                action: "reveal",
                key: eventBaseKey.toLowerCase()
              },
              event
            );
            return;
          }
          const revealButton = getAnswerRevealButton(document);
          if (shouldLogKey) {
            console.log("[QB_SUPPORT][reveal-target]", {
              key: getShortcutBaseKey(settings.revealKey),
              target: describeElement(revealButton),
              meta: describeElementMeta(revealButton),
              url: location.href,
              frame: window === window.top ? "top" : "iframe"
            });
          }
          if (revealButton) {
            if (debug) {
              console.debug("[QB_SUPPORT][reveal]", {
                target: describeElement(revealButton)
              });
            }
            event.preventDefault();
            event.stopPropagation();
            const beforeState = getRevealState();
            clickWithFallback(revealButton, { tag: "reveal", logAlways: shouldLogKey });
            if (shouldLogKey) {
              window.setTimeout(() => {
                const afterState = getRevealState();
                console.log("[QB_SUPPORT][reveal-effect]", {
                  key: getShortcutBaseKey(settings.revealKey),
                  before: beforeState,
                  after: afterState,
                  changed: !isSameRevealState(beforeState, afterState),
                  frame: window === window.top ? "top" : "iframe"
                });
              }, 200);
            }
            return;
          }
          const submitButton = getSubmitButton(document);
          if (shouldLogKey) {
            console.log("[QB_SUPPORT][submit-target]", {
              key,
              target: describeElement(submitButton),
              meta: describeElementMeta(submitButton),
              url: location.href,
              frame: window === window.top ? "top" : "iframe"
            });
          }
          if (debug) {
            console.debug("[QB_SUPPORT][submit]", {
              target: describeElement(submitButton)
            });
          }
          if (submitButton) {
            event.preventDefault();
            event.stopPropagation();
            const beforeState = getRevealState();
            clickWithFallback(submitButton, { tag: "submit", logAlways: shouldLogKey });
            if (shouldLogKey) {
              window.setTimeout(() => {
                const afterState = getRevealState();
                console.log("[QB_SUPPORT][submit-effect]", {
                  key,
                  before: beforeState,
                  after: afterState,
                  changed: !isSameRevealState(beforeState, afterState),
                  frame: window === window.top ? "top" : "iframe"
                });
              }, 200);
            }
            void clickRevealWhenReady();
          }
        }
      },
      { capture: true }
    );
    document.addEventListener(
      "click",
      (event) => {
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (!target || !isInteractiveTarget(target)) return;
        console.log("[QB_SUPPORT][click-capture]", {
          type: event.type,
          trusted: event.isTrusted,
          target: describeElement(target),
          url: location.href,
          frame: window === window.top ? "top" : "iframe"
        });
      },
      { capture: true }
    );
    document.addEventListener(
      "mousedown",
      (event) => {
        if (!panel || panel.classList.contains("is-hidden")) return;
        const target = event.target;
        if (!target) return;
        if (panel.contains(target)) return;
        if (launcher && launcher.contains(target)) return;
        void closeSettingsPanel();
      },
      { capture: true }
    );
  }
  function removeHeaderGearButton() {
    const legacy2 = document.getElementById("qb-support-gear");
    if (legacy2) legacy2.remove();
  }
  function updateInfoPanel(info) {
    if (!panel) return;
    setField("id", info.id ?? "-");
    setField("progress", info.progressText ?? "-");
    setField("options", info.optionCount?.toString() ?? "-");
    setField("pageRef", info.pageRef ?? "-");
    setField("tags", info.tags.length > 0 ? info.tags.join(", ") : "-");
    setField("updated", formatTime(info.updatedAt));
  }
  function setField(key, value) {
    const field = infoFields[key];
    if (field) field.textContent = value;
  }
  function setStatus(message, isError) {
    if (!statusField) return;
    statusField.textContent = message;
    statusField.classList.toggle("is-error", isError);
    if (message) {
      window.setTimeout(() => {
        if (statusField?.textContent === message) {
          statusField.textContent = "";
        }
      }, 2400);
    }
  }
  function isSameInfo(a, b) {
    return a.id === b.id && a.progressText === b.progressText && a.pageRef === b.pageRef && a.optionCount === b.optionCount && a.tags.join(",") === b.tags.join(",");
  }
  function makeSectionTitle(text) {
    const title = document.createElement("button");
    title.type = "button";
    title.className = "qb-support-section-title qb-support-section-toggle";
    title.textContent = text;
    title.setAttribute("aria-expanded", "true");
    const toggle = () => {
      const section = title.parentElement;
      if (!section) return;
      const collapsed = section.dataset.collapsed === "true";
      section.dataset.collapsed = collapsed ? "false" : "true";
      title.setAttribute("aria-expanded", collapsed ? "true" : "false");
    };
    title.addEventListener("click", toggle);
    title.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        toggle();
      }
    });
    return title;
  }
  function makeSpan(text) {
    const span = document.createElement("span");
    span.textContent = text;
    return span;
  }
  function createSwitch(labelText, checked, onChange) {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "qb-support-toggle-input";
    input.checked = checked;
    input.addEventListener("change", () => {
      onChange(input.checked);
    });
    const label2 = document.createElement("label");
    label2.className = "qb-support-toggle qb-support-switch";
    label2.appendChild(input);
    label2.appendChild(makeSpan(labelText));
    const track = document.createElement("span");
    track.className = "qb-support-switch-track";
    label2.appendChild(track);
    return { label: label2, input };
  }
  function createOverlaySelect(options2, className) {
    const select = document.createElement("select");
    select.className = `qb-support-select qb-support-select-overlay qb-support-select-pill${className ? ` ${className}` : ""}`;
    options2.forEach(({ value, label: label2 }) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label2;
      select.appendChild(option);
    });
    return select;
  }
  function formatTime(timestamp) {
    const date = new Date(timestamp);
    const hours = `${date.getHours()}`.padStart(2, "0");
    const minutes = `${date.getMinutes()}`.padStart(2, "0");
    const seconds = `${date.getSeconds()}`.padStart(2, "0");
    return `${hours}:${minutes}:${seconds}`;
  }
  function debounce(fn, delay) {
    let timer = null;
    return (...args) => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => fn(...args), delay);
    };
  }
  function consumeShortcutEvent(event) {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
  }
  function isTypingDeep(event) {
    const first = event.composedPath?.()[0] ?? null;
    if (first !== event.target && isTypingTarget(first)) return true;
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    if (active !== document.activeElement && isTypingTarget(active)) return true;
    return Boolean(event.target?.closest?.("#uw-support-chat"));
  }
  function isTypingTarget(target) {
    if (!target || !(target instanceof HTMLElement)) return false;
    if (!isElementVisible(target)) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName;
    if (tag === "INPUT") {
      const input = target;
      const type = (input.type || "text").toLowerCase();
      if (type === "hidden" || type === "checkbox" || type === "radio" || type === "button" || type === "submit" || type === "file") {
        return false;
      }
      if (input.disabled || input.readOnly) return false;
      return true;
    }
    if (tag === "TEXTAREA") {
      const textarea = target;
      if (textarea.disabled || textarea.readOnly) return false;
      return true;
    }
    return tag === "SELECT";
  }
  function isElementVisible(target) {
    if (target.offsetParent !== null) return true;
    const rect = target.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }
  function isQuestionPage() {
    return isQuestionDocument(document, location.href);
  }
  function getQuestionPageDiagnostics() {
    return {
      readyState: document.readyState,
      title: document.title,
      hasLegacyContainer: document.querySelector(".question-container") !== null,
      hasQuestionIdQuery: new URLSearchParams(location.search).has("question_id"),
      buttonCount: document.querySelectorAll("button").length,
      htmlRendererCount: document.querySelectorAll(".html_renderer").length,
      iframeSources: listFrameSources(),
      bodyText: (document.body?.innerText ?? "").replace(/\s+/g, " ").trim().slice(0, 500)
    };
  }
  function isQbHost() {
    return location.hostname.includes("qb.medilink-study.com");
  }
  function isInputHost() {
    return location.hostname.includes("input.medilink-study.com");
  }
  function isMoshiHost2() {
    return isMoshiHost(location.href);
  }
  function attachMessageHandlers() {
    window.addEventListener("message", (event) => {
      if (event.origin !== QB_TOP_ORIGIN && event.origin !== QB_ACTION_ORIGIN) return;
      const data = event.data;
      if (!data || data.__qb_support !== true) return;
      if (data.type === "QB_ACTION") {
        const action = data.action;
        const key = typeof data.key === "string" ? data.key : "";
        const index = typeof data.index === "number" ? data.index : null;
        console.log("[QB_SUPPORT][action-recv]", {
          url: location.href,
          frame: window === window.top ? "top" : "iframe",
          action,
          key,
          index
        });
        handleActionInFrame(action, key, index, "message");
        return;
      }
      if (data.type === "QB_QUESTION_REQUEST") {
        if (!isInputHost() && window === window.top) return;
        const snapshot = extractQuestionSnapshot(document, location.href);
        const response = {
          __qb_support: true,
          type: "QB_QUESTION_SNAPSHOT",
          requestId: data.requestId ?? null,
          snapshot
        };
        const target = event.source && "postMessage" in event.source ? event.source : window.parent;
        try {
          target.postMessage(response, QB_TOP_ORIGIN);
        } catch (error) {
          console.warn("[QB_SUPPORT][question-reply]", error);
        }
        return;
      }
      if (data.type === "QB_QUESTION_SNAPSHOT") {
        if (data.snapshot) {
          updateSnapshot(data.snapshot);
        }
      }
    });
  }
  function findTargetFrame() {
    const frames = Array.from(document.querySelectorAll("iframe"));
    for (const frame of frames) {
      const src = frame.getAttribute("src") ?? "";
      if (src.includes("input.medilink-study.com")) {
        return frame.contentWindow;
      }
    }
    return null;
  }
  function postToInputFrame(message) {
    const errors = [];
    const target = findTargetFrame();
    if (target) {
      try {
        target.postMessage(message, QB_ACTION_ORIGIN);
        return { sent: true, method: "querySelector", frameIndex: null, errors };
      } catch (error) {
        errors.push(`querySelector: ${String(error)}`);
      }
    }
    return { sent: false, method: "none", frameIndex: null, errors };
  }
  function requestQuestionSnapshotFromFrame(timeoutMs) {
    return new Promise((resolve) => {
      const requestId = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      const handler = (event) => {
        if (event.origin !== QB_ACTION_ORIGIN) return;
        const data = event.data;
        if (!data || data.__qb_support !== true) return;
        if (data.type !== "QB_QUESTION_SNAPSHOT") return;
        if (data.requestId !== requestId) return;
        window.removeEventListener("message", handler);
        resolve(data.snapshot ?? null);
      };
      window.addEventListener("message", handler);
      const result = postToInputFrame({
        __qb_support: true,
        type: "QB_QUESTION_REQUEST",
        requestId
      });
      if (!result.sent) {
        window.removeEventListener("message", handler);
        resolve(null);
        return;
      }
      window.setTimeout(() => {
        window.removeEventListener("message", handler);
        resolve(null);
      }, timeoutMs);
    });
  }
  function logFramesOnce() {
    if (document.documentElement.dataset.qbSupportFrames === "true") return;
    document.documentElement.dataset.qbSupportFrames = "true";
    if (window !== window.top) return;
    console.log("[QB_SUPPORT][frames]", {
      url: location.href,
      frameCount: document.querySelectorAll("iframe").length,
      sources: listFrameSources(),
      windowFrames: window.frames.length
    });
  }
  function listFrameSources() {
    const frames = Array.from(document.querySelectorAll("iframe"));
    return frames.map((frame) => frame.getAttribute("src") ?? "");
  }
  function getTemplateShortcutKeys() {
    const keys = [];
    for (const template of getEnabledChatTemplates()) {
      const normalized = normalizeShortcut(template.shortcut);
      if (!normalized) continue;
      const parts = normalized.split("+");
      const key = parts[parts.length - 1];
      if (key) keys.push(key);
    }
    return keys;
  }
  function getShortcutBaseKey(shortcut) {
    const normalized = normalizeShortcut(shortcut);
    if (!normalized) return "";
    const parts = normalized.split("+");
    return parts[parts.length - 1] ?? "";
  }
  function getEventBaseKey(event) {
    const code = event.code ?? "";
    if (code.startsWith("Key")) return code.slice(3).toUpperCase();
    if (code.startsWith("Digit")) return code.slice(5);
    return normalizeKey(event.key);
  }
  function isPlainShortcut(shortcut) {
    const normalized = normalizeShortcut(shortcut);
    return Boolean(normalized && !normalized.includes("+"));
  }
  function isPlainShortcutMatch(event, shortcut, eventBaseKey) {
    if (!isPlainShortcut(shortcut)) return false;
    if (hasModifier(event)) return false;
    return eventBaseKey === getShortcutBaseKey(shortcut);
  }
  function isTargetKey(event) {
    const key = getEventBaseKey(event);
    const optionKeys = settings.optionKeys.map((shortcut) => getShortcutBaseKey(shortcut)).filter(Boolean);
    return key === getShortcutBaseKey(settings.navPrevKey) || key === getShortcutBaseKey(settings.navNextKey) || key === getShortcutBaseKey(settings.revealKey) || key === getShortcutBaseKey(defaultSettings.revealKey) || CHAT_ENABLED && key === getShortcutBaseKey(CHAT_TOGGLE_SHORTCUT) || CHAT_ENABLED && getTemplateShortcutKeys().includes(key) || optionKeys.includes(key);
  }
  function hasModifier(event) {
    return event.metaKey || event.ctrlKey || event.altKey;
  }
  function getChatTemplateShortcut(event) {
    if (!CHAT_ENABLED) return null;
    for (const template of getEnabledChatTemplates()) {
      if (!template.shortcut) continue;
      if (isShortcutMatch(event, template.shortcut)) return template;
    }
    return null;
  }
  function normalizeKey(rawKey) {
    if (rawKey === " ") return "Space";
    if (rawKey.length === 1) return rawKey.toUpperCase();
    const lower = rawKey.toLowerCase();
    if (lower === "arrowleft") return "ArrowLeft";
    if (lower === "arrowright") return "ArrowRight";
    if (lower === "arrowup") return "ArrowUp";
    if (lower === "arrowdown") return "ArrowDown";
    if (lower === "escape" || lower === "esc") return "Escape";
    if (lower === "enter") return "Enter";
    if (lower === "tab") return "Tab";
    if (lower === "backspace") return "Backspace";
    return rawKey;
  }
  function handleActionInFrame(action, key, index, source) {
    if (!isQuestionPage()) return;
    const frameLabel = window === window.top ? "top" : "iframe";
    if (action === "nav") {
      const target = getNavigationTarget(document, getNavigationDirection(key));
      console.log("[QB_SUPPORT][nav-target]", JSON.stringify({
        key,
        target: describeElement(target),
        meta: describeElementMeta(target),
        url: location.href,
        frame: frameLabel,
        source
      }));
      if (!target) return;
      const beforeUrl = location.href;
      if (source === "local") {
        clickWithFallback(target, { tag: "nav", logAlways: true });
      } else {
        void (async () => {
          const ok = await clickWithCdp(target, "nav");
          if (!ok) clickWithFallback(target, { tag: "nav", logAlways: true });
        })();
      }
      window.setTimeout(() => {
        console.log("[QB_SUPPORT][nav-effect]", JSON.stringify({
          key,
          beforeUrl,
          afterUrl: location.href,
          changed: location.href !== beforeUrl,
          frame: frameLabel,
          source
        }));
      }, 200);
      return;
    }
    if (action === "option") {
      if (index === null) return;
      const options2 = getOptionElements(document);
      if (options2.length <= index) return;
      const clickable = getClickableOptionElement(options2[index]);
      console.log("[QB_SUPPORT][option-target]", {
        key,
        index,
        optionCount: options2.length,
        target: describeElement(clickable),
        meta: describeElementMeta(clickable),
        url: location.href,
        frame: frameLabel,
        source
      });
      if (!clickable) return;
      const beforeState = getOptionState(options2[index]);
      void (async () => {
        const ok = await clickWithCdp(clickable, "option");
        if (!ok) clickWithFallback(clickable, { tag: "option", logAlways: true });
      })();
      window.setTimeout(() => {
        const afterState = getOptionState(options2[index]);
        console.log("[QB_SUPPORT][option-effect]", {
          key,
          before: beforeState,
          after: afterState,
          changed: !isSameOptionState(beforeState, afterState),
          frame: frameLabel,
          source
        });
      }, 120);
      return;
    }
    if (action === "reveal") {
      const revealButton = getAnswerRevealButton(document);
      console.log("[QB_SUPPORT][reveal-target]", JSON.stringify({
        key,
        target: describeElement(revealButton),
        meta: describeElementMeta(revealButton),
        url: location.href,
        frame: frameLabel,
        source
      }));
      if (revealButton) {
        const beforeState = getRevealState();
        if (source === "local") {
          clickWithFallback(revealButton, { tag: "reveal", logAlways: true });
        } else {
          void (async () => {
            const ok = await clickWithCdp(revealButton, "reveal");
            if (!ok) clickWithFallback(revealButton, { tag: "reveal", logAlways: true });
          })();
        }
        window.setTimeout(() => {
          const afterState = getRevealState();
          console.log("[QB_SUPPORT][reveal-effect]", {
            key,
            before: beforeState,
            after: afterState,
            changed: !isSameRevealState(beforeState, afterState),
            frame: frameLabel,
            source
          });
        }, 200);
        return;
      }
      const submitButton = getSubmitButton(document);
      console.log("[QB_SUPPORT][submit-target]", JSON.stringify({
        key,
        target: describeElement(submitButton),
        meta: describeElementMeta(submitButton),
        url: location.href,
        frame: frameLabel,
        source
      }));
      if (submitButton) {
        const beforeState = getRevealState();
        if (source === "local") {
          clickWithFallback(submitButton, { tag: "submit", logAlways: true });
        } else {
          void (async () => {
            const ok = await clickWithCdp(submitButton, "submit");
            if (!ok) clickWithFallback(submitButton, { tag: "submit", logAlways: true });
          })();
        }
        window.setTimeout(() => {
          const afterState = getRevealState();
          console.log("[QB_SUPPORT][submit-effect]", {
            key,
            before: beforeState,
            after: afterState,
            changed: !isSameRevealState(beforeState, afterState),
            frame: frameLabel,
            source
          });
        }, 200);
        void clickRevealWhenReady();
      }
    }
  }
  function isInteractiveTarget(element) {
    return Boolean(
      element.closest(
        ".multiple-answer-options, .single-answer-options, #answerSection, .custom-icon-arrow_left, .custom-icon-arrow_right"
      )
    );
  }
  function sendAction(payload, event) {
    event.preventDefault();
    event.stopPropagation();
    if (window !== window.top) return;
    if (hasLocalActionTarget(payload)) {
      console.log("[QB_SUPPORT][action-local]", {
        url: location.href,
        frame: "top",
        action: payload.action,
        key: payload.key,
        index: payload.index ?? null,
        reason: "target-in-top"
      });
      handleActionInFrame(payload.action, payload.key, payload.index ?? null, "local");
      return;
    }
    const message = {
      __qb_support: true,
      type: "QB_ACTION",
      action: payload.action,
      key: payload.key,
      index: payload.index ?? null
    };
    const result = postToInputFrame(message);
    if (!result.sent) {
      console.log("[QB_SUPPORT][action-sent]", {
        url: location.href,
        frame: "top",
        action: payload.action,
        key: payload.key,
        index: payload.index ?? null,
        status: "no-target-frame",
        frames: listFrameSources(),
        frameCount: window.frames.length,
        errors: result.errors
      });
      console.log("[QB_SUPPORT][action-local]", {
        url: location.href,
        frame: "top",
        action: payload.action,
        key: payload.key,
        index: payload.index ?? null,
        reason: "no-target-frame"
      });
      handleActionInFrame(payload.action, payload.key, payload.index ?? null, "local");
      return;
    }
    console.log("[QB_SUPPORT][action-sent]", {
      url: location.href,
      frame: "top",
      action: payload.action,
      key: payload.key,
      index: payload.index ?? null,
      status: "sent",
      method: result.method,
      frameIndex: result.frameIndex
    });
  }
  function getNavigationDirection(key) {
    const normalizedKey = normalizeKey(key).toLowerCase();
    const nextKey = getShortcutBaseKey(settings.navNextKey).toLowerCase();
    if (normalizedKey === nextKey || normalizedKey === "arrowright") return "next";
    return "prev";
  }
  function hasLocalActionTarget(payload) {
    if (!isQuestionDocument(document, location.href)) return false;
    if (payload.action === "nav") {
      return Boolean(getNavigationTarget(document, getNavigationDirection(payload.key)));
    }
    if (payload.action === "option") {
      const index = payload.index ?? -1;
      return index >= 0 && Boolean(getOptionElements(document)[index]);
    }
    return Boolean(getAnswerRevealButton(document) ?? getSubmitButton(document));
  }
  function getOptionState(option) {
    if (!option) return null;
    const ans = option.querySelector(".ans") ?? option;
    const input = option.querySelector("input");
    return {
      active: ans.classList.contains("active"),
      checked: input ? input.checked : null,
      className: option.className.toString(),
      labelClassName: option.firstElementChild?.className?.toString() ?? null,
      ariaPressed: option.getAttribute("aria-pressed"),
      ariaChecked: option.getAttribute("aria-checked"),
      style: option.getAttribute("style"),
      text: (ans.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 80)
    };
  }
  function isSameOptionState(a, b) {
    return JSON.stringify(a ?? {}) === JSON.stringify(b ?? {});
  }
  function getRevealState() {
    const answerSection = document.getElementById("answerSection");
    const button = answerSection?.querySelector(".btn");
    return {
      hasAnswerSection: Boolean(answerSection),
      buttonText: button?.textContent?.trim() ?? null,
      answerSectionText: answerSection?.textContent?.trim().slice(0, 80) ?? null
    };
  }
  function isSameRevealState(a, b) {
    return JSON.stringify(a) === JSON.stringify(b);
  }
  function logInjectionOnce() {
    if (document.documentElement.dataset.qbSupportInjected === "true") return;
    document.documentElement.dataset.qbSupportInjected = "true";
    const manifest = getManifest();
    const version = manifest?.version ?? "unknown";
    console.log("[QB_SUPPORT][inject]", {
      url: location.href,
      frame: window === window.top ? "top" : "iframe",
      ts: Date.now(),
      version
    });
  }
  function ensureMarker() {
    if (document.getElementById(MARKER_ID)) return;
    const marker = document.createElement("div");
    const manifest = getManifest();
    const version = manifest?.version ?? "unknown";
    marker.id = MARKER_ID;
    marker.dataset.version = version;
    marker.textContent = `QB_SUPPORT injected v${version}`;
    Object.assign(marker.style, {
      position: "fixed",
      bottom: "8px",
      left: "8px",
      zIndex: "2147483647",
      fontSize: "10px",
      opacity: "0.4",
      padding: "2px 6px",
      borderRadius: "6px",
      background: "rgba(8, 18, 28, 0.6)",
      color: "#f5fbff",
      pointerEvents: "none"
    });
    document.body.appendChild(marker);
  }
  function toggleMarker(visible) {
    const marker = document.getElementById(MARKER_ID);
    if (!marker) return;
    marker.style.display = visible ? "block" : "none";
  }
  function applySidebarVisibility(searchVisible, noteVisible) {
    const styleId = "qb-support-sidebar-style";
    let style = document.getElementById(styleId);
    if (!searchVisible && !noteVisible) {
      if (!style) {
        style = document.createElement("style");
        style.id = styleId;
        style.textContent = `
        .contents__right { display: none !important; }
        .contents__left { width: 100% !important; }
        .question-container { max-width: none !important; }
        .question-wrapper .header,
        .question-main {
          margin-left: auto !important;
          margin-right: 0 !important;
        }
      `;
        document.head.appendChild(style);
      }
    } else if (style) {
      style.remove();
    }
    toggleWidgetVisibility(
      "qb-support-search-style",
      ".widget-search, [data-testid='side-search-header'], [data-testid='side-search-body']",
      searchVisible
    );
    toggleWidgetVisibility(
      "qb-support-note-style",
      ".widget-note, [data-testid='side-note-header'], [data-testid='side-note-body'], #fab-note",
      noteVisible
    );
  }
  function toggleWidgetVisibility(styleId, selector, visible) {
    let style = document.getElementById(styleId);
    if (!visible) {
      if (!style) {
        style = document.createElement("style");
        style.id = styleId;
        document.head.appendChild(style);
      }
      style.textContent = `
      ${selector} { display: none !important; }
    `;
      return;
    }
    if (style) style.remove();
  }
  async function clickRevealWhenReady() {
    const revealButton = await waitForRevealButton(2e3);
    if (settings.debugEnabled) {
      console.debug("[QB_SUPPORT][reveal-wait]", {
        found: !!revealButton,
        target: describeElement(revealButton)
      });
    }
    if (!revealButton) return;
    clickWithFallback(revealButton, {
      tag: "reveal-wait",
      logAlways: settings.debugEnabled
    });
  }
  function waitForRevealButton(timeoutMs) {
    return new Promise((resolve) => {
      const initial = getAnswerRevealButton(document);
      if (initial) {
        if (settings.debugEnabled) {
          console.debug("[QB_SUPPORT][reveal-check]", {
            phase: "initial",
            target: describeElement(initial)
          });
        }
        resolve(initial);
        return;
      }
      const observer = new MutationObserver(() => {
        const found = getAnswerRevealButton(document);
        if (found) {
          observer.disconnect();
          if (settings.debugEnabled) {
            console.debug("[QB_SUPPORT][reveal-check]", {
              phase: "mutation",
              target: describeElement(found)
            });
          }
          resolve(found);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      window.setTimeout(() => {
        observer.disconnect();
        if (settings.debugEnabled) {
          console.debug("[QB_SUPPORT][reveal-check]", {
            phase: "timeout"
          });
        }
        resolve(null);
      }, timeoutMs);
    });
  }
  function clickWithFallback(target, options2) {
    const tag = options2?.tag;
    const logAlways = options2?.logAlways ?? false;
    const events = ["pointerdown", "mousedown", "pointerup", "mouseup"];
    for (const type of events) {
      const event = createPointerLikeEvent(type);
      const result = target.dispatchEvent(event);
      logClick(tag, `dispatch:${type}`, target, logAlways, result);
    }
    target.click();
    logClick(tag, "element.click", target, logAlways);
  }
  function describeElement(element) {
    if (!element) return null;
    const tag = element.tagName.toLowerCase();
    const cls = element.className ? `.${element.className.toString().trim().replace(/\\s+/g, ".")}` : "";
    const text = (element.textContent ?? "").trim().replace(/\\s+/g, " ").slice(0, 80);
    return `${tag}${cls}${text ? ` "${text}"` : ""}`;
  }
  async function clickWithCdp(target, tag) {
    target.scrollIntoView({ block: "center", inline: "center" });
    const rect = target.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    try {
      const response = await sendRuntimeMessage({
        type: "QB_CDP_CLICK",
        x,
        y
      });
      if (response?.ok) {
        console.log("[QB_SUPPORT][cdp-click]", { tag, ok: true, x, y });
        return true;
      }
      const error = response?.error ?? "Unknown error";
      console.warn("[QB_SUPPORT][cdp-click]", { tag, ok: false, error, x, y });
      setStatus(`CDP click\u5931\u6557: ${error}`, true);
    } catch (error) {
      console.warn("[QB_SUPPORT][cdp-click]", { tag, ok: false, error });
      setStatus("CDP click\u5931\u6557", true);
    }
    return false;
  }
  function describeElementMeta(element) {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    return {
      connected: element.isConnected,
      rect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        w: Math.round(rect.width),
        h: Math.round(rect.height)
      },
      display: style.display,
      visibility: style.visibility,
      opacity: style.opacity,
      pointerEvents: style.pointerEvents,
      offsetParent: element.offsetParent ? element.offsetParent.tagName : null
    };
  }
  function createPointerLikeEvent(type) {
    const init2 = { bubbles: true, cancelable: true };
    if (type.startsWith("pointer") && "PointerEvent" in window) {
      return new PointerEvent(type, init2);
    }
    return new MouseEvent(type, init2);
  }
  function logClick(tag, method, target, logAlways, result) {
    if (!settings.debugEnabled && !logAlways) return;
    const payload = {
      tag,
      method,
      target: describeElement(target)
    };
    if (typeof result === "boolean") payload.result = result;
    console.log("[QB_SUPPORT][click]", payload);
  }
  start();
})();
