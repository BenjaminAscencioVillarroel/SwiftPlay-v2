import { esc } from "../../core/view_helpers.js";

export function renderTickets(state) {
  const tk = state.tickets || { items: [], filePath: "TICKETS.md", filter: "pending", search: "", editingId: "", draft: {}, copiedPrompt: false, loading: false, error: "" };
  const allItems = Array.isArray(tk.items) ? tk.items : [];
  const pendingCount = allItems.filter((x) => x.status !== "resolved").length;
  const resolvedCount = allItems.filter((x) => x.status === "resolved").length;
  const curFilter = tk.filter || "pending";
  const q = String(tk.search || "").trim().toLowerCase();
  const filtered = allItems.filter((item) => {
    if (curFilter === "pending" && item.status === "resolved") return false;
    if (curFilter === "resolved" && item.status !== "resolved") return false;
    if (!q) return true;
    return (
      String(item.title || "").toLowerCase().includes(q) ||
      String(item.description || "").toLowerCase().includes(q) ||
      String(item.platform || "").toLowerCase().includes(q) ||
      String(item.id || "").toLowerCase().includes(q) ||
      String(item.author || "").toLowerCase().includes(q) ||
      String(item.assignee || "").toLowerCase().includes(q)
    );
  });

  const draft = tk.draft || {};
  const isEditing = Boolean(tk.editingId);
  const selPlat = draft.platform || "General";
  const selKind = draft.kind || "bug";
  const selPrio = draft.priority || "normal";
  const selAssignee = String(draft.assignee || "").trim();
  const baseContributors = Array.isArray(tk.contributors) ? tk.contributors.slice() : [];
  if (selAssignee && !baseContributors.some((c) => c.toLowerCase() === selAssignee.toLowerCase())) {
    baseContributors.push(selAssignee);
  }
  const assigneeOptions = baseContributors;
  const platOptions = ["General", "YouTube", "YT Music", "Kick", "Twitch", "Discord", "Gemini", "Web", "WatchParty"];
  const kindMap = {
    bug: { label: "🐛 Fallo / Arreglar", cls: "is-bug" },
    feature: { label: "✨ Mejora / Agregar", cls: "is-feature" },
    optimization: { label: "⚡ Optimización", cls: "is-opt" },
  };
  const prioMap = {
    high: { label: "Alta", cls: "prio-high" },
    normal: { label: "Normal", cls: "prio-normal" },
    low: { label: "Baja", cls: "prio-low" },
  };

  return `
    <div class="tickets-wrap">
      <div class="tickets-banner">
        <div class="tickets-banner-info">
          <div class="tickets-banner-title">📋 Tickets de Equipo · Sincronizados por GitHub</div>
          <div class="tickets-banner-sub">Se sincroniza en la rama <code>tickets</code> de GitHub y en <code>${esc(tk.filePath || "SwiftPlay-v2/TICKETS.md")}</code>. Cuando abras Antigravity, solo dile: <b>"lee el apartado de tickets"</b>.</div>
          <div class="tickets-sync-line ${tk.remoteSynced ? "is-ok" : ""}">
            <span>${tk.loading ? "⏳ Sincronizando con GitHub..." : (tk.remoteSynced ? "☁️" : "💾")} ${esc(tk.remoteStatus || "Listo")}</span>
            ${tk.authorName ? `<span class="tk-author-self">Tu usuario: <b>${esc(tk.authorName)}</b></span>` : ""}
          </div>
        </div>
        <div class="tickets-banner-actions">
          <button type="button" class="subtab-pill active" data-action="tickets-copy-prompt" title="Copiar instrucción lista para pegar en Antigravity">${tk.copiedPrompt ? "✓ Instrucción copiada" : "📋 Copiar instrucción"}</button>
          <button type="button" class="subtab-pill ${tk.loading ? "" : "active"}" data-action="tickets-reload" ${tk.loading ? "disabled" : ""} title="Traer tickets del equipo y subir los tuyos a GitHub">${tk.loading ? "⏳ Sincronizando..." : "↻ Sincronizar con GitHub"}</button>
          ${resolvedCount > 0 ? `<button type="button" class="subtab-pill" data-action="tickets-clear-resolved" title="Eliminar tickets ya resueltos">🧹 Limpiar resueltos (${resolvedCount})</button>` : ""}
        </div>
      </div>

      ${tk.error ? `<div class="tickets-error-msg" role="alert">${esc(tk.error)}</div>` : ""}

      <div class="tickets-grid">
        <section class="tickets-form-card">
          <h2 class="tickets-card-heading" id="tickets-form-heading">${isEditing ? `✎ Editando #${esc(tk.editingId)}` : "+ Nuevo ticket o nota"}</h2>
          <form id="tickets-form" action="#tickets" method="POST" aria-labelledby="tickets-form-heading">
            <div class="tk-field">
              <label for="tk-title-input">Título o resumen corto <span aria-hidden="true">*</span></label>
              <input
                type="text"
                id="tk-title-input"
                name="title"
                class="tk-input"
                required
                maxlength="140"
                value="${esc(draft.title || "")}"
                placeholder="Ej: Al cambiar calidad en Kick parpadea el audio"
                autocomplete="off"
              />
            </div>

            <div class="tk-row-2">
              <div class="tk-field">
                <label for="tk-plat-select">Apartado / Plataforma</label>
                <select id="tk-plat-select" name="platform" class="tk-select">
                  ${platOptions.map((p) => `<option value="${esc(p)}" ${selPlat === p ? "selected" : ""}>${esc(p)}</option>`).join("")}
                </select>
              </div>
              <div class="tk-field">
                <label for="tk-prio-select">Prioridad</label>
                <select id="tk-prio-select" name="priority" class="tk-select">
                  <option value="high" ${selPrio === "high" ? "selected" : ""}>🔴 Alta</option>
                  <option value="normal" ${selPrio === "normal" ? "selected" : ""}>🟡 Normal</option>
                  <option value="low" ${selPrio === "low" ? "selected" : ""}>🟢 Baja</option>
                </select>
              </div>
            </div>

            <div class="tk-field">
              <label for="tk-assignee-select">Responsable (colaboradores Git)</label>
              <select id="tk-assignee-select" name="assignee" class="tk-select">
                <option value="" ${!selAssignee ? "selected" : ""}>Sin asignar</option>
                ${assigneeOptions.map((name) => `<option value="${esc(name)}" ${selAssignee.toLowerCase() === String(name).toLowerCase() ? "selected" : ""}>${esc(name)}</option>`).join("")}
              </select>
            </div>

            <fieldset class="tk-fieldset">
              <legend>Tipo de ticket</legend>
              <div class="tk-radio-row">
                <label class="tk-radio-pill ${selKind === "bug" ? "selected" : ""}" for="tk-kind-bug">
                  <input type="radio" id="tk-kind-bug" name="kind" value="bug" ${selKind === "bug" ? "checked" : ""} />
                  <span>🐛 Fallo / Arreglar</span>
                </label>
                <label class="tk-radio-pill ${selKind === "feature" ? "selected" : ""}" for="tk-kind-feature">
                  <input type="radio" id="tk-kind-feature" name="kind" value="feature" ${selKind === "feature" ? "checked" : ""} />
                  <span>✨ Agregar / Mejora</span>
                </label>
                <label class="tk-radio-pill ${selKind === "optimization" ? "selected" : ""}" for="tk-kind-opt">
                  <input type="radio" id="tk-kind-opt" name="kind" value="optimization" ${selKind === "optimization" ? "checked" : ""} />
                  <span>⚡ Optimización</span>
                </label>
              </div>
            </fieldset>

            <div class="tk-field">
              <label for="tk-desc-input">Qué falló o qué quieres que haga Antigravity</label>
              <textarea
                id="tk-desc-input"
                name="description"
                class="tk-textarea"
                rows="5"
                maxlength="2400"
                placeholder="Explica con tus palabras qué pasó, cuándo ocurre o cómo te gustaría que funcione..."
              >${esc(draft.description || "")}</textarea>
            </div>

            <div class="tk-form-btns">
              <button type="submit" class="subtab-pill active tk-submit-btn">${isEditing ? "💾 Guardar cambios" : "+ Guardar ticket"}</button>
              ${isEditing ? `<button type="button" class="subtab-pill" data-action="tickets-cancel-edit">Cancelar</button>` : ""}
            </div>
          </form>
        </section>

        <section class="tickets-list-card">
          <div class="tickets-list-toolbar">
            <div class="tickets-tabs" role="tablist" aria-label="Filtrar tickets por estado">
              <button type="button" role="tab" class="tickets-tab" aria-selected="${curFilter === "pending" ? "true" : "false"}" data-ticket-filter="pending">Pendientes (${pendingCount})</button>
              <button type="button" role="tab" class="tickets-tab" aria-selected="${curFilter === "resolved" ? "true" : "false"}" data-ticket-filter="resolved">Resueltos (${resolvedCount})</button>
              <button type="button" role="tab" class="tickets-tab" aria-selected="${curFilter === "all" ? "true" : "false"}" data-ticket-filter="all">Todos (${allItems.length})</button>
            </div>
            <search class="tickets-search-box">
              <label for="tk-filter-search" class="visually-hidden">Filtrar tickets</label>
              <input
                type="search"
                id="tk-filter-search"
                name="q"
                class="tk-search-input"
                value="${esc(tk.search || "")}"
                placeholder="Filtrar tickets..."
                autocomplete="off"
                autocorrect="off"
                spellcheck="false"
              />
            </search>
          </div>

          <div class="tickets-items-scroll" role="status" aria-live="polite">
            ${filtered.length
              ? filtered.map((t) => {
                  const isRes = t.status === "resolved";
                  const kInfo = kindMap[t.kind] || kindMap.bug;
                  const pInfo = prioMap[t.priority] || prioMap.normal;
                  return `
                    <article class="ticket-item-card ${isRes ? "is-resolved" : ""}">
                      <div class="ticket-item-top">
                        <div class="ticket-badges">
                          <span class="tk-id-badge">#${esc(t.id)}</span>
                          ${t.author ? `<span class="tk-author-badge" title="Creado por ${esc(t.author)}">👤 ${esc(t.author)}</span>` : ""}
                          ${t.assignee ? `<span class="tk-assignee-badge" title="Responsable asignado">🎯 ${esc(t.assignee)}</span>` : ""}
                          <span class="tk-plat-badge">${esc(t.platform || "General")}</span>
                          <span class="tk-kind-badge ${kInfo.cls}">${kInfo.label}</span>
                          <span class="tk-prio-badge ${pInfo.cls}">Prioridad: ${pInfo.label}</span>
                        </div>
                        <span class="tk-date-txt">${esc(isRes && t.resolved_at ? `Resuelto · ${t.resolved_at}` : (t.created_at || ""))}</span>
                      </div>
                      <div class="ticket-item-title">${esc(t.title)}</div>
                      ${t.description ? `<div class="ticket-item-desc">${esc(t.description)}</div>` : ""}
                      <div class="ticket-item-actions">
                        <button type="button" class="subtab-pill ${isRes ? "" : "active"}" data-ticket-toggle="${esc(t.id)}">${isRes ? "↺ Reabrir como pendiente" : "✓ Marcar resuelto"}</button>
                        <button type="button" class="subtab-pill" data-ticket-edit="${esc(t.id)}">✎ Editar</button>
                        <button type="button" class="subtab-pill tk-del-btn" data-ticket-delete="${esc(t.id)}" title="Eliminar ticket">🗑 Eliminar</button>
                      </div>
                    </article>`;
                }).join("")
              : `<div class="tickets-empty-state">
                   <div style="font-size:26px;margin-bottom:6px">${curFilter === "resolved" ? "✅" : "📋"}</div>
                   <div style="font-size:14px;font-weight:700;color:var(--text)">${curFilter === "resolved" ? "Aún no hay tickets resueltos" : q ? "Ningún ticket coincide con tu búsqueda" : "No tienes tickets pendientes"}</div>
                   <div style="font-size:12.5px;color:var(--muted);max-width:390px;margin:4px auto 0">Anota a la izquierda cualquier fallo o mejora mientras usas SwiftPlay; quedará guardado en <code>TICKETS.md</code> para que Antigravity lo lea directamente.</div>
                 </div>`}
          </div>
        </section>
      </div>
    </div>`;
}
