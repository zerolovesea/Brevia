// 界面、桌面控制层和推理进程共用这些模板。正文是可整体替换的任务指令，不含输出协议。
(() => {
  // 仅用于构建出厂模板。编辑、另存或推理时都直接使用完整正文，不再追加这些段落。
  // 用于识别已录制会议中未改动的出厂快照。改过正文的副本始终使用自定义格式。
  const originalOutline = {
    zh: '按顺序使用以下二级标题：会议摘要、核心结论、议题讨论、已确认决定、行动项、待确认事项、关键数据。空章节写“—”。议题用三级标题，涉及因果时用问题作标题。合并重复内容，以后续更正为准，核对数字与对应条件。',
    en: 'Use these level-two headings in order: Meeting Summary, Key Conclusions, Topic Discussion, Confirmed Decisions, Action Items, Open Questions, Key Figures. Put “—” in empty sections. Give each topic a level-three heading, phrased as a question for causal explanations. Combine duplicates, apply later corrections and check figures against their conditions.',
    es: 'Usa estos títulos de segundo nivel en orden: Resumen de la reunión, Conclusiones clave, Temas tratados, Decisiones confirmadas, Tareas, Cuestiones pendientes, Cifras clave. Escribe «—» en secciones vacías. Usa subtítulos de tercer nivel para cada tema y preguntas para las causas. Unifica repeticiones, aplica las correcciones posteriores y verifica cifras y condiciones.',
    ja: '次の順に見出しレベル2を使う。会議概要、主な結論、議題別の討議、決定事項、アクション項目、要確認事項、主要データ。空の節には「—」を記す。議題はレベル3の見出しにし、因果関係は問いの形にする。重複をまとめ、後の訂正を反映し、数値と条件を照合する。',
    ko: '2단계 제목을 다음 순서로 쓰세요. 회의 요약, 핵심 결론, 안건 논의, 확정된 결정, 실행 항목, 확인할 사항, 주요 데이터. 빈 항목에는 “—”를 쓰세요. 안건마다 3단계 제목을 쓰고 원인을 설명할 때는 질문형으로 쓰세요. 중복을 합치고 이후 정정을 반영하며 수치와 조건을 확인하세요.',
    fr: 'Utilisez dans cet ordre les titres de niveau 2 suivants : Résumé de la réunion, Conclusions principales, Sujets discutés, Décisions confirmées, Actions à mener, Questions en suspens, Chiffres clés. Indiquez « — » dans les sections vides. Utilisez un titre de niveau 3 par sujet, sous forme de question pour expliquer les causes. Regroupez les doublons, intégrez les corrections et vérifiez les chiffres et leurs conditions.',
    de: 'Nutze in dieser Reihenfolge Überschriften der Ebene 2: Besprechungsübersicht, Zentrale Schlussfolgerungen, Besprochene Themen, Bestätigte Entscheidungen, Aufgaben, Offene Fragen, Kennzahlen. Setze „—“ in leere Abschnitte. Verwende pro Thema eine Überschrift der Ebene 3, bei Ursachen als Frage. Fasse Wiederholungen zusammen, übernimm spätere Korrekturen und prüfe Zahlen und Bedingungen.',
    ru: 'Используй заголовки второго уровня по порядку: Краткое содержание, Основные выводы, Обсуждение тем, Принятые решения, Задачи, Открытые вопросы, Ключевые данные. В пустых разделах ставь «—». Темы выделяй заголовками третьего уровня, причины формулируй в виде вопросов. Объедини повторы, учти поздние исправления и проверь цифры и условия.',
    ar: 'استخدم عناوين المستوى الثاني بالترتيب التالي: ملخص الاجتماع، الاستنتاجات الرئيسية، الموضوعات التي نوقشت، القرارات المؤكدة، بنود العمل، المسائل المعلقة، الأرقام الرئيسية. ضع «—» في الأقسام الفارغة. استخدم عنوانًا من المستوى الثالث لكل موضوع وصغه كسؤال عند شرح الأسباب. ادمج التكرار واعتمد التصحيحات اللاحقة وراجع الأرقام وشروطها.',
  };
  const outline = {
    zh: '开头简述最重要的结果和下一步。按议题合并前后发言，使用具体的小标题，解释判断、依据与取舍。区分已定、提议、暂缓和有条件才考虑的方案。列出已接受的任务和仍影响执行的未决问题。保留数字的对象、单位和前提。省略空章节、套话、重复确认和已解决的问题。',
    en: 'Lead with the outcome and next step. Group related remarks across the meeting under specific topic titles. Explain trade-offs. Separate decisions from proposals, deferrals and conditional plans. Include accepted actions and unresolved questions. Keep figures with units and scope. Omit empty sections and repetition.',
    es: 'Empieza con el resultado y el siguiente paso. Agrupa el debate por tema y explica los motivos. Distingue decisiones, propuestas, aplazamientos y condiciones. Incluye tareas aceptadas, dudas pendientes y cifras con su contexto. Omite repeticiones y secciones vacías.',
    ja: '冒頭に結論と次の行動を示す。発言を議題ごとにまとめ、判断の根拠を記す。決定、提案、保留、条件付きの案を区別する。合意した作業、未解決の問題、数値の対象と単位を残す。重複や空の節は省く。',
    ko: '핵심 결과와 다음 단계로 시작하세요. 주제별로 논의와 근거를 정리하고 결정, 제안, 보류, 조건부 계획을 구분하세요. 합의한 작업, 미해결 사항, 수치의 단위와 범위를 담고 빈 섹션과 반복은 생략하세요.',
    fr: 'Commencez par le résultat et la suite. Regroupez les échanges par sujet et expliquez les arbitrages. Distinguez décisions, propositions, reports et conditions. Indiquez les tâches acceptées, les questions en suspens et le contexte des chiffres. Omettez les répétitions et les sections vides.',
    de: 'Beginne mit Ergebnis und nächstem Schritt. Ordne die Beiträge nach Thema und erkläre die Gründe. Trenne Beschlüsse, Vorschläge, Vertagungen und Bedingungen. Nenne vereinbarte Aufgaben, offene Fragen und den Bezug der Zahlen. Vermeide Wiederholungen und leere Abschnitte.',
    ru: 'Начни с итога и следующего шага. Объедини обсуждение по темам и объясни мотивы. Различай решения, предложения, отложенные и условные планы. Укажи согласованные задачи, открытые вопросы и контекст чисел. Опусти повторы и пустые разделы.',
    ar: 'ابدأ بالنتيجة والخطوة التالية. اجمع النقاش حسب الموضوع واشرح المبررات. ميّز بين القرارات والمقترحات والتأجيل والخطط المشروطة. اذكر المهام المتفق عليها والمسائل العالقة وسياق الأرقام. احذف التكرار والأقسام الفارغة.',
  };
  const conciseNote = {
    zh: '每次最多给出一条建议，写成一行，不超过 64 字。新话题用二级标题，其他笔记用无序列表。注明数字的含义和日期对应的事项。跳过重复、笼统或已记下的内容，没有合适的信息就不建议。',
    en: 'Suggest at most one note per request, on one line of up to 64 characters. Use a level-two heading for a new topic and a bullet for other notes. Explain what figures and dates refer to. Skip vague, repeated or already recorded information. Suggest nothing if there is no match.',
    es: 'Sugiere como máximo una nota por vez en una sola línea de hasta 64 caracteres. Usa un título de segundo nivel para un tema nuevo y una viñeta para las demás notas. Indica a qué se refieren las cifras y fechas. Omite datos vagos, repetidos o ya anotados. Si no hay nada pertinente, no sugieras nada.',
    ja: '提案は一度に1件まで、1行64文字以内にする。新しい議題はレベル2の見出し、ほかのメモは箇条書きにする。数値や日付の対象を明記する。曖昧な内容、重複、記録済みの内容は省き、該当しなければ提案しない。',
    ko: '한 번에 최대 한 건만 한 줄 64자 이내로 제안하세요. 새 주제에는 2단계 제목을, 나머지 메모에는 글머리 기호를 쓰세요. 수치와 날짜의 대상을 밝히세요. 모호하거나 중복되거나 이미 기록된 내용은 빼고 적절한 내용이 없으면 제안하지 마세요.',
    fr: 'Proposez au plus une note à la fois, sur une ligne de 64 caractères maximum. Utilisez un titre de niveau 2 pour un nouveau sujet et une puce pour les autres notes. Précisez à quoi se rapportent les chiffres et les dates. Écartez les éléments vagues, répétés ou déjà notés. Sans élément pertinent, ne proposez rien.',
    de: 'Schlage jeweils höchstens eine Notiz in einer Zeile mit maximal 64 Zeichen vor. Nutze für neue Themen eine Überschrift der Ebene 2, sonst einen Aufzählungspunkt. Nenne den Bezug von Zahlen und Daten. Überspringe vage, wiederholte oder bereits notierte Inhalte. Mache ohne passende Information keinen Vorschlag.',
    ru: 'Предлагай не более одной заметки за раз, в одну строку до 64 символов. Для новой темы используй заголовок второго уровня, для остальных заметок — пункт списка. Поясняй, к чему относятся числа и даты. Пропускай общие фразы, повторы и уже записанное. Если подходящих сведений нет, ничего не предлагай.',
  };
  const translationOnly = {
    zh: '只输出译文，不添加解释。',
    en: 'Return only the translation, without explanations.',
    es: 'Devuelve solo la traducción, sin explicaciones.',
    ja: '訳文だけを出力し、解説は加えない。',
    ko: '설명 없이 번역문만 출력하세요.',
    fr: 'Donnez uniquement la traduction, sans explication.',
    de: 'Gib nur die Übersetzung ohne Erläuterungen aus.',
    ru: 'Выведи только перевод без пояснений.',
  };
  function builtin(format, { label, ...instructions }) {
    const template = { label };
    for (const [language, text] of Object.entries(instructions))
      template[language] = text + '\n' + format[language];
    return template;
  }
  const templates = {
    summary: {
      general: builtin(outline, {
        label: '通用',
        zh: '为没有参会的同事写一份纪要。先概括整场会议最重要的进展和结论，再按议题梳理讨论、分歧和未决问题。\n说明重要决定的理由和影响，保留关键数字、条件和后续修正。列出行动项及会上明确的负责人和期限。',
        en: 'Write minutes for a colleague who missed the meeting. Start with the main developments and conclusions, then group the discussion, disagreements and open questions by topic.\nExplain the reasons and implications of key decisions. Keep important figures, conditions and later corrections. List actions with any stated owners and deadlines.',
        es: 'Redacta el acta para quien no asistió. Resume primero los avances y conclusiones, luego agrupa los debates, desacuerdos y preguntas abiertas por tema.\nExplica los motivos y efectos de las decisiones. Conserva cifras, condiciones y correcciones. Enumera las tareas con los responsables y plazos indicados.',
        ja: '欠席者向けに議事録を作成する。主な進展と結論を先にまとめ、議題ごとに議論、意見の相違、未解決の点を整理する。\n重要な決定の理由と影響を説明し、数値、条件、後からの訂正を残す。対応事項には明示された担当者と期限を添える。',
        ko: '참석하지 못한 동료를 위해 주요 진전과 결론부터 요약하고 안건별로 논의, 이견, 미해결 질문을 정리하세요.\n주요 결정의 근거와 영향을 설명하고 핵심 수치, 조건, 정정 사항을 보존하세요. 후속 조치에 명시된 담당자와 기한을 적으세요.',
        fr: 'Rédigez un compte rendu pour les absents. Résumez les avancées et conclusions, puis regroupez les échanges, désaccords et questions ouvertes par sujet.\nExpliquez les motifs et les effets des décisions. Conservez les chiffres, conditions et rectifications. Indiquez les actions avec les responsables et échéances cités.',
        de: 'Schreibe ein Protokoll für Abwesende. Fasse Fortschritte und Ergebnisse zusammen und ordne Diskussionen, unterschiedliche Positionen und offene Fragen nach Themen.\nErkläre Gründe und Folgen der Beschlüsse. Bewahre Zahlen, Bedingungen und Korrekturen. Liste Aufgaben mit den genannten Zuständigen und Fristen auf.',
        ru: 'Составь протокол для тех, кто пропустил встречу. Сначала изложи главные результаты, затем сгруппируй обсуждения, разногласия и открытые вопросы по темам.\nОбъясни причины и последствия решений. Сохрани важные числа, условия и поправки. Укажи задачи, названных исполнителей и сроки.',
        ar: 'لخّص أبرز المستجدات والنتائج لمن لم يحضر الاجتماع. رتّب النقاش والخلافات والأسئلة المفتوحة حسب الموضوع. اشرح أسباب القرارات وآثارها واحتفظ بالأرقام والشروط والتصحيحات. اذكر المهام والمسؤولين والمواعيد المعلنة.',
      }),
      weekly: builtin(outline, {
        label: '周会',
        zh: '按项目或工作线整理本周进展。对照上次计划，区分已完成、进行中和延期的事项，保留关键指标及变化原因。\n列出阻碍、影响和需要协调的资源。最后整理下周计划，注明会上确认的负责人、交付时间和依赖关系。',
        en: 'Organize this week’s progress by project or workstream. Compare it with the previous plan, distinguishing completed, ongoing and delayed work. Keep key metrics and reasons for changes.\nList blockers, their impact and help needed. Close with next week’s plans, including agreed owners, delivery dates and dependencies.',
        es: 'Ordena los avances semanales por proyecto. Compáralos con el plan anterior y distingue tareas terminadas, en curso y retrasadas. Conserva indicadores y motivos de los cambios.\nEnumera obstáculos, efectos y apoyos necesarios. Cierra con el plan de la próxima semana, responsables, fechas y dependencias acordadas.',
        ja: '今週の進捗をプロジェクト別に整理する。前回の計画と照らして完了、進行中、遅延を分け、主な指標と変化の理由を残す。\n障害、影響、必要な支援を挙げる。来週の計画に合意した担当者、納期、依存関係を添える。',
        ko: '프로젝트별로 이번 주 진척을 정리하세요. 지난 계획과 비교해 완료, 진행, 지연을 구분하고 주요 지표와 변동 이유를 기록하세요.\n장애 요인과 영향, 필요한 지원을 적고 다음 주 계획에 합의한 담당자, 납기 및 선행 조건을 포함하세요.',
        fr: 'Présentez les avancées de la semaine par projet. Comparez-les au plan précédent, en distinguant le travail terminé, en cours ou en retard. Relevez les indicateurs clés et les causes des écarts.\nIndiquez les blocages, leurs effets et les aides nécessaires. Terminez par le plan de la semaine suivante avec responsables, dates et dépendances convenus.',
        de: 'Ordne den Wochenfortschritt nach Projekt. Vergleiche ihn mit dem letzten Plan und unterscheide erledigte, laufende und verspätete Aufgaben. Nenne Kennzahlen und Gründe für Änderungen.\nBenenne Hindernisse, Folgen und nötige Hilfe. Schließe mit dem Plan für nächste Woche samt vereinbarten Zuständigkeiten, Terminen und Abhängigkeiten.',
        ru: 'Сгруппируй итоги недели по проектам. Сравни их с прошлым планом, раздели завершённые, текущие и отложенные задачи. Сохрани показатели и причины изменений.\nОпиши препятствия, их последствия и нужную помощь. В конце укажи план на следующую неделю, согласованных исполнителей, сроки и зависимости.',
        ar: 'رتّب تقدم الأسبوع حسب المشروع وقارنه بالخطة السابقة. ميّز بين المنجز والجاري والمتأخر واذكر المؤشرات وأسباب التغير والعوائق وآثارها. اختم بخطة الأسبوع المقبل والمسؤوليات والمواعيد المتفق عليها.',
      }),
      interview: builtin(outline, {
        label: '访谈',
        zh: '按访谈问题整理受访者的观点、动机和具体经历。保留能说明问题的例子、原话和使用场景，区分受访者的回答与提问者的假设。\n标出前后说法有变化或仍不明确的地方，列出值得进一步追问的问题。',
        en: 'Group the interviewee’s views, motivations and experiences by question. Retain illustrative examples, quotes and context. Distinguish answers from the interviewer’s assumptions.\nFlag changed or unclear statements and list questions worth following up.',
        es: 'Agrupa por pregunta las opiniones, motivaciones y experiencias de la persona entrevistada. Conserva ejemplos, citas y contexto. Separa las respuestas de las hipótesis de quien pregunta.\nDestaca cambios y ambigüedades y enumera preguntas de seguimiento.',
        ja: '質問ごとに回答者の意見、動機、体験を整理する。具体例、発言、利用場面を残し、回答と聞き手の仮説を区別する。\n説明が変わった点や曖昧な点を示し、追加で確認したい質問を挙げる。',
        ko: '질문별로 응답자의 관점, 동기, 경험을 정리하세요. 구체적인 사례와 발언, 상황을 보존하고 답변과 질문자의 가정을 구분하세요.\n진술이 달라진 부분과 모호한 점을 표시하고 후속 질문을 제시하세요.',
        fr: 'Regroupez par question les opinions, motivations et expériences de la personne interrogée. Gardez les exemples, citations et situations concrètes. Distinguez les réponses des hypothèses de la personne qui interroge.\nSignalez les évolutions ou ambiguïtés et les questions à approfondir.',
        de: 'Ordne Ansichten, Motive und Erfahrungen der befragten Person nach Fragen. Bewahre Beispiele, Zitate und Kontext. Trenne Antworten von Annahmen der fragenden Person.\nMarkiere geänderte oder unklare Aussagen und sammle sinnvolle Nachfragen.',
        ru: 'Сгруппируй мнения, мотивы и опыт собеседника по вопросам интервью. Сохрани примеры, цитаты и контекст. Отдели ответы от предположений интервьюера.\nОтметь изменения позиции и неясности. Перечисли вопросы для уточнения.',
        ar: 'رتّب آراء المشارك ودوافعه وتجاربه حسب أسئلة المقابلة. احتفظ بالأمثلة والاقتباسات والسياق وميّز الإجابات عن افتراضات المحاور. حدّد ما تغير أو بقي غامضًا وأسئلة المتابعة.',
      }),
      review: builtin(outline, {
        label: '评审',
        zh: '说明评审目标、候选方案和判断标准，逐项对比方案的收益、成本与风险。把发现的问题与对应依据、原因和影响放在一起。\n区分已通过的决定、需要修改的内容和待验证的假设，整理修改建议、负责人及复核条件。',
        en: 'Describe the review goals, proposals and criteria. Compare benefits, costs and risks. Link each finding to its evidence, causes and impact.\nSeparate approved decisions, required revisions and assumptions to verify. List proposed changes, owners and conditions for re-review.',
        es: 'Describe los objetivos, propuestas y criterios de evaluación. Compara beneficios, costes y riesgos. Relaciona cada hallazgo con sus pruebas, causas y efectos.\nDistingue decisiones aprobadas, cambios necesarios e hipótesis por verificar. Indica mejoras propuestas, responsables y criterios de revisión.',
        ja: 'レビューの目的、候補案、評価基準を示し、利点、コスト、リスクを比較する。指摘ごとに根拠、原因、影響をまとめる。\n承認事項、要修正点、検証待ちの仮説を分け、改善案、担当者、再確認の条件を整理する。',
        ko: '검토 목적, 제안 및 평가 기준을 설명하고 이점, 비용, 위험을 비교하세요. 문제별 근거, 원인, 영향을 함께 정리하세요.\n승인 사항, 수정할 내용, 검증할 가설을 구분하고 개선안, 담당자 및 재검토 조건을 적으세요.',
        fr: 'Présentez les objectifs, propositions et critères de la revue. Comparez avantages, coûts et risques. Reliez chaque constat à ses preuves, causes et effets.\nDistinguez décisions validées, modifications requises et hypothèses à vérifier. Listez les corrections proposées, les responsables et les critères de réexamen.',
        de: 'Beschreibe Ziele, Vorschläge und Prüfkriterien. Vergleiche Nutzen, Kosten und Risiken. Verknüpfe jeden Befund mit Belegen, Ursachen und Folgen.\nTrenne genehmigte Beschlüsse, nötige Änderungen und zu prüfende Annahmen. Nenne Verbesserungen, Zuständige und Bedingungen für die erneute Prüfung.',
        ru: 'Опиши цели, варианты и критерии оценки. Сравни выгоды, затраты и риски. Свяжи замечания с обоснованием, причинами и последствиями.\nРаздели одобренные решения, необходимые изменения и гипотезы для проверки. Укажи предлагаемые правки, ответственных и условия повторной оценки.',
        ar: 'وضّح أهداف المراجعة والمقترحات والمعايير. قارن الفوائد والتكاليف والمخاطر واربط كل ملاحظة بالأدلة والأسباب والآثار. ميّز القرارات المعتمدة عن التعديلات والفرضيات واذكر المسؤوليات وشروط إعادة التقييم.',
      }),
    },
    ai_note: {
      general: builtin(conciseNote, {
        label: '通用',
        zh: '从最近的讨论中挑出最值得记下的新信息，例如关键结论、待办、风险或重要数字。用简短、独立的一句话写清主体和具体内容。跳过寒暄、重复发言和没有实质进展的讨论。',
        en: 'Pick the most useful new point from the recent discussion, such as a conclusion, action, risk or key figure. Write a brief standalone sentence naming the subject and specifics. Skip small talk, repetition and exchanges without new information.',
        es: 'Elige la novedad más útil del debate reciente, como una conclusión, tarea, riesgo o cifra clave. Redacta una frase breve y autónoma con sujeto y detalles. Omite saludos, repeticiones y comentarios sin novedades.',
        ja: '直近の議論から結論、対応事項、リスク、重要な数値など、最も記録価値のある新情報を選ぶ。主語と内容が明確な短い一文にし、挨拶や繰り返し、新情報のない発言は省く。',
        ko: '최근 논의에서 결론, 할 일, 위험, 주요 수치 등 가장 유용한 새 정보를 골라 주체와 내용을 짧고 명확한 한 문장으로 쓰세요. 인사, 반복, 진전 없는 대화는 건너뛰세요.',
        fr: 'Relevez le point nouveau le plus utile des derniers échanges, par exemple une conclusion, une action, un risque ou un chiffre clé. Rédigez une phrase autonome et précise. Écartez les politesses et répétitions.',
        de: 'Wähle die wichtigste neue Information aus dem letzten Gespräch, etwa ein Ergebnis, eine Aufgabe, ein Risiko oder eine Kennzahl. Formuliere einen kurzen, eigenständigen Satz mit klarem Bezug. Überspringe Floskeln und Wiederholungen.',
        ru: 'Выбери самое полезное новое сведение из последних реплик, например вывод, задачу, риск или важную цифру. Запиши его коротким самостоятельным предложением. Пропусти приветствия и повторы.',
      }),
      actions: builtin(conciseNote, {
        label: '行动项',
        zh: '优先记录刚刚确认的任务或承诺。用动词开头，写清交付内容，并附上明确提到的负责人、截止时间和前置条件。不要把讨论中的建议当作已分配的任务。',
        en: 'Prioritize newly agreed tasks or commitments. Start with a verb, specify the deliverable and include any stated owner, deadline and prerequisites. Keep suggestions distinct from assignments.',
        es: 'Prioriza tareas y compromisos recién acordados. Empieza con un verbo, indica el entregable y añade responsable, plazo y requisitos si se mencionan. Distingue propuestas de tareas asignadas.',
        ja: '新たに合意した作業や約束を優先する。行動を端的に示し、成果物と明示された担当者、期限、前提条件を記す。提案と割り当て済みの作業を区別する。',
        ko: '방금 합의한 작업과 약속을 우선 기록하세요. 행동을 중심으로 결과물과 명시된 담당자, 기한, 선행 조건을 적으세요. 제안과 배정된 작업을 구분하세요.',
        fr: 'Privilégiez les tâches et engagements qui viennent d’être convenus. Commencez par un verbe, précisez le livrable, le responsable, l’échéance et les prérequis cités. Distinguez les propositions des tâches attribuées.',
        de: 'Halte vorrangig neu vereinbarte Aufgaben und Zusagen fest. Beginne mit einem Verb und nenne das Ergebnis sowie ausdrücklich genannte Zuständige, Fristen und Voraussetzungen. Unterscheide Vorschläge von Aufträgen.',
        ru: 'В первую очередь фиксируй согласованные задачи и обязательства. Начни с глагола, укажи результат и названные сроки, исполнителя и условия. Отличай предложения от поручений.',
      }),
      decisions: builtin(conciseNote, {
        label: '已确认决定',
        zh: '优先记录刚刚确认或变更的决定，说明选择了什么方案、主要依据和适用条件。明确区分最终决定、暂定意见和仍有争议的部分。',
        en: 'Prioritize newly confirmed or revised decisions. Identify the chosen option, its main rationale and applicable conditions. Distinguish final decisions from tentative views and unresolved disagreements.',
        es: 'Prioriza las decisiones recién confirmadas o modificadas. Indica la opción elegida, su motivo y condiciones. Distingue decisiones definitivas, opiniones provisionales y desacuerdos pendientes.',
        ja: '新たに確定または変更された決定を優先し、選択した案、主な理由、適用条件を記す。最終決定、暫定意見、意見が分かれている点を区別する。',
        ko: '새로 확정되거나 변경된 결정을 우선 기록하고 선택한 방안, 주요 근거, 적용 조건을 설명하세요. 최종 결정과 잠정 의견, 남은 이견을 구분하세요.',
        fr: 'Privilégiez les décisions qui viennent d’être confirmées ou révisées. Indiquez le choix, sa justification et ses conditions. Distinguez les décisions finales des avis provisoires et des désaccords persistants.',
        de: 'Halte neue oder geänderte Beschlüsse mit der gewählten Option, den wichtigsten Gründen und Bedingungen fest. Unterscheide endgültige Entscheidungen, vorläufige Meinungen und offene Streitpunkte.',
        ru: 'Отмечай прежде всего новые или изменённые решения. Укажи выбранный вариант, обоснование и условия. Различай окончательные решения, предварительные мнения и спорные вопросы.',
      }),
    },
    translation: {
      general: builtin(translationOnly, {
        label: '通用',
        zh: '忠实传达原意，用自然流畅的目标语言表达。保留说话人的语气、专有名词、数字和单位，前后使用一致的术语。',
        en: 'Convey the original meaning in natural, fluent language. Preserve the speaker’s tone, proper names, numbers and units. Use consistent terminology.',
        es: 'Transmite fielmente el sentido original con naturalidad. Conserva el tono, los nombres propios, las cifras y las unidades. Usa términos coherentes.',
        ja: '原意に忠実で自然な訳にする。話し手の口調、固有名詞、数字、単位を保ち、用語を統一する。',
        ko: '원문의 의미를 자연스럽고 유창하게 전달하세요. 화자의 말투, 고유명사, 숫자, 단위를 유지하고 용어를 일관되게 사용하세요.',
        fr: 'Restituez fidèlement le sens dans une langue naturelle et fluide. Conservez le ton, les noms propres, les nombres et les unités. Employez une terminologie cohérente.',
        de: 'Gib den Sinn natürlich und flüssig wieder. Bewahre Tonfall, Eigennamen, Zahlen und Einheiten. Verwende Begriffe einheitlich.',
        ru: 'Точно передай смысл естественным языком. Сохрани тон говорящего, имена, числа и единицы измерения. Используй единообразную терминологию.',
      }),
      formal: builtin(translationOnly, {
        label: '商务正式',
        zh: '采用简洁、礼貌的商务书面表达。准确保留专业术语、职务、金额和时间，区分建议、承诺和已确认的决定，保留原文的确定程度。',
        en: 'Use concise, courteous business language. Preserve technical terms, roles, amounts and dates. Distinguish proposals, commitments and decisions, retaining the original degree of certainty.',
        es: 'Usa un lenguaje profesional, cortés y conciso. Respeta términos técnicos, cargos, importes y fechas. Distingue propuestas, compromisos y decisiones, manteniendo el grado de certeza original.',
        ja: '簡潔で丁寧なビジネス文体にする。専門用語、役職、金額、日時を正確に保つ。提案、約束、決定を区別し、原文の確度を維持する。',
        ko: '간결하고 정중한 비즈니스 문체를 사용하세요. 전문 용어, 직책, 금액, 일시를 정확하게 유지하고 제안, 약속, 결정을 구분해 확실성의 정도를 보존하세요.',
        fr: 'Employez un registre professionnel, courtois et concis. Respectez les termes techniques, fonctions, montants et dates. Distinguez propositions, engagements et décisions en conservant le degré de certitude initial.',
        de: 'Formuliere knapp und höflich im geschäftlichen Stil. Übernimm Fachbegriffe, Funktionen, Beträge und Termine genau. Unterscheide Vorschläge, Zusagen und Beschlüsse entsprechend dem ursprünglichen Grad an Gewissheit.',
        ru: 'Используй лаконичный и вежливый деловой стиль. Точно передай термины, должности, суммы и даты. Различай предложения, обязательства и решения, сохраняя степень уверенности.',
      }),
      casual: builtin(translationOnly, {
        label: '自然口语',
        zh: '用日常对话中自然的短句表达，保留原话的情绪、幽默和委婉程度。习惯用语按语境意译，避免生硬直译。',
        en: 'Use short, conversational sentences. Preserve emotion, humor and tact. Translate idioms by meaning in context and avoid awkward literal phrasing.',
        es: 'Usa frases breves y coloquiales. Mantén la emoción, el humor y el tacto. Adapta las expresiones al contexto y evita traducciones literales forzadas.',
        ja: '自然な話し言葉で短く表現し、感情、ユーモア、婉曲さを保つ。慣用句は文脈に合わせて意訳し、不自然な直訳は避ける。',
        ko: '일상 대화처럼 짧고 자연스럽게 표현하고 감정, 유머, 완곡함을 유지하세요. 관용구는 맥락에 맞게 옮기고 어색한 직역을 피하세요.',
        fr: 'Utilisez des phrases courtes et naturelles à l’oral. Préservez les émotions, l’humour et les nuances. Adaptez les expressions au contexte en évitant les calques.',
        de: 'Verwende kurze, natürliche Sätze wie im Gespräch. Bewahre Stimmung, Humor und Zurückhaltung. Übertrage Redewendungen sinngemäß und vermeide steife Formulierungen.',
        ru: 'Используй короткие разговорные фразы. Сохрани эмоции, юмор и деликатность высказывания. Передавай идиомы по смыслу с учётом контекста, избегай буквальных оборотов.',
      }),
    },
  };
  function text(kind, id, language) {
    if (!Object.hasOwn(templates[kind], id)) throw new Error('Unknown prompt template');
    const row = templates[kind][id];
    return Object.hasOwn(row, language) && language !== 'label' ? row[language] : row.en;
  }
  function isSummaryTemplate(value) {
    return Object.values(templates.summary).some((row) =>
      Object.entries(row).some(([language, body]) => {
        if (language === 'label') return false;
        const prior = body.slice(0, -outline[language].length) + originalOutline[language];
        return value === body || value === prior;
      }),
    );
  }
  const library = { templates, text, isSummaryTemplate };
  if (typeof module === 'object' && module.exports) module.exports = library;
  else window.BreviaPromptLibrary = library;
})();
