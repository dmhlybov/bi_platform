/**
 * Страница «Администрирование»: пользователи, создание/редактирование, активность.
 */
import { SkeletonGrid } from "../components/SkeletonCard.jsx";

const USER_TYPE_LABEL = { client: "Клиент", employee: "Сотрудник" };
const USER_TYPE_BADGE = { client: "badge--default", employee: "badge--info" };

function roleBadge(user) {
  if (user.is_admin) return { cls: "badge--accent", label: "Администратор" };
  return { cls: USER_TYPE_BADGE[user.user_type] || "badge--default", label: USER_TYPE_LABEL[user.user_type] || user.user_type };
}

function FormField({ label, hint, children }) {
  return (
    <div className="ch-field">
      <label className="ch-field-label">{label}</label>
      {hint && <span className="ch-field-hint">{hint}</span>}
      {children}
    </div>
  );
}

export function AdminPage({ ctx }) {
  const {
    adminTab,
    setAdminTab,
    activityUserId,
    setActivityUserId,
    userActivityLogs,
    setUserActivityLogs,
    users,
    adminTagFilter,
    setAdminTagFilter,
    adminRoleFilter,
    setAdminRoleFilter,
    adminActiveFilter,
    setAdminActiveFilter,
    adminTagsList,
    filteredAdminUsers,
    usersLoading,
    usersError,
    loadUsers: retryUsers,
    adminUserForm,
    setAdminUserForm,
    startEditUser,
    resetAdminUserForm,
    createUser,
    loginAsUser,
  } = ctx;

  const activityUser = users?.find((u) => u.id === activityUserId);

  return (
    <div className="adm-page">
      {/* ── Таб-навигация ── */}
      <div className="adm-header">
        <h1 className="ch-list-title">Администрирование</h1>
        <div className="adm-tab-bar">
          <button
            type="button"
            className={`adm-tab${adminTab === "list" ? " adm-tab--active" : ""}`}
            onClick={() => setAdminTab("list")}
          >
            Пользователи
          </button>
          <button
            type="button"
            className={`adm-tab${adminTab === "create" ? " adm-tab--active" : ""}`}
            onClick={() => { setAdminTab("create"); resetAdminUserForm(); }}
          >
            + Создать
          </button>
          {adminTab === "activity" && activityUser && (
            <span className="adm-tab adm-tab--active">
              Активность: {activityUser.full_name || activityUser.email}
            </span>
          )}
        </div>
      </div>

      {/* ── Список пользователей ── */}
      {adminTab === "list" && (
        <>
          <div className="adm-filters">
            <div className="adm-filter-group">
              <label className="ch-field-label">Тег</label>
              <select className="select adm-filter-select" value={adminTagFilter} onChange={(e) => setAdminTagFilter(e.target.value)}>
                <option value="">Все</option>
                {(adminTagsList || []).map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div className="adm-filter-group">
              <label className="ch-field-label">Роль</label>
              <select className="select adm-filter-select" value={adminRoleFilter} onChange={(e) => setAdminRoleFilter(e.target.value)}>
                <option value="">Все</option>
                <option value="client">Клиент</option>
                <option value="employee">Сотрудник</option>
              </select>
            </div>
            <div className="adm-filter-group">
              <label className="ch-field-label">Статус</label>
              <select className="select adm-filter-select" value={adminActiveFilter} onChange={(e) => setAdminActiveFilter(e.target.value)}>
                <option value="">Все</option>
                <option value="active">Активен</option>
                <option value="inactive">Неактивен</option>
              </select>
            </div>
          </div>

          {usersLoading ? (
            <SkeletonGrid count={3} height="56px" />
          ) : usersError ? (
            <div className="ch-empty">
              <div className="ch-empty-icon">⚠️</div>
              <div className="ch-empty-title">Ошибка загрузки</div>
              <div className="ch-empty-sub">{usersError}</div>
              <button type="button" className="btn-primary" onClick={retryUsers}>Повторить</button>
            </div>
          ) : filteredAdminUsers.length > 0 ? (
            <div className="adm-table-wrap">
              <table className="adm-table">
                <thead>
                  <tr>
                    <th>Пользователь</th>
                    <th>Роль</th>
                    <th>Теги</th>
                    <th>Последний вход</th>
                    <th>Статус</th>
                    <th>Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAdminUsers.map((user) => {
                    const rb = roleBadge(user);
                    return (
                      <tr key={user.id}>
                        <td>
                          <div className="adm-user-cell">
                            <span className="adm-user-name">{user.full_name || "—"}</span>
                            <span className="adm-user-email">{user.email}</span>
                          </div>
                        </td>
                        <td>
                          <span className={`badge ${rb.cls}`}>{rb.label}</span>
                        </td>
                        <td>
                          {(user.tags || []).length > 0 ? (
                            <div className="adm-tags-cell">
                              {(user.tags || []).map((t) => (
                                <span key={t} className="badge badge--default">{t}</span>
                              ))}
                            </div>
                          ) : (
                            <span className="adm-muted">—</span>
                          )}
                        </td>
                        <td>
                          <span className="adm-muted">
                            {user.last_login_at
                              ? new Date(user.last_login_at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" })
                              : "—"}
                          </span>
                        </td>
                        <td>
                          <span className={`badge ${user.is_active ? "badge--success" : "badge--danger"}`}>
                            {user.is_active ? "✓ Активен" : "✕ Неактивен"}
                          </span>
                        </td>
                        <td>
                          <div className="adm-row-actions">
                            <button
                              type="button"
                              className="btn-ghost adm-action-btn"
                              onClick={() => { startEditUser(user); setAdminTab("create"); }}
                              title="Изменить"
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/>
                                <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>
                              </svg>
                            </button>
                            <button
                              type="button"
                              className="btn-ghost adm-action-btn"
                              onClick={() => { setActivityUserId(user.id); setAdminTab("activity"); }}
                              title="Активность"
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
                              </svg>
                            </button>
                            <button
                              type="button"
                              className="btn-ghost adm-action-btn"
                              onClick={() => loginAsUser(user.id)}
                              disabled={!user.is_active}
                              title="Войти под пользователем"
                            >
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/>
                                <polyline points="10 17 15 12 10 7"/>
                                <line x1="15" y1="12" x2="3" y2="12"/>
                              </svg>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="ch-empty">
              <div className="ch-empty-icon">👤</div>
              <div className="ch-empty-title">
                {users?.length ? "Нет пользователей по фильтрам" : "Нет пользователей"}
              </div>
              <div className="ch-empty-sub">
                {users?.length ? "Измените параметры фильтрации" : "Создайте первого пользователя"}
              </div>
            </div>
          )}
        </>
      )}

      {/* ── Активность ── */}
      {adminTab === "activity" && activityUserId && (
        <div className="adm-activity-page">
          <div className="adm-activity-header">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => { setAdminTab("list"); setActivityUserId(null); setUserActivityLogs([]); }}
            >
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: 4 }}>
                <polyline points="15 18 9 12 15 6"/>
              </svg>
              К списку
            </button>
            <h2 className="adm-activity-title">
              Активность: {activityUser?.full_name || activityUser?.email || activityUserId}
            </h2>
          </div>

          {userActivityLogs.length > 0 ? (
            <div className="adm-activity-list">
              {userActivityLogs.map((log) => (
                <div key={log.id} className="adm-activity-item">
                  <span className="adm-activity-time">
                    {log.created_at ? new Date(log.created_at).toLocaleString("ru-RU") : ""}
                  </span>
                  <span className="adm-activity-action">{log.action}</span>
                  {log.resource_type && (
                    <span className="badge badge--default adm-activity-resource">
                      {log.resource_type}{log.resource_id ? ` #${log.resource_id}` : ""}
                    </span>
                  )}
                  {log.meta && Object.keys(log.meta).length > 0 && (
                    <span className="adm-activity-meta">{JSON.stringify(log.meta)}</span>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="ch-empty">
              <div className="ch-empty-icon">📋</div>
              <div className="ch-empty-title">Нет записей активности</div>
            </div>
          )}
        </div>
      )}

      {/* ── Создать / Редактировать ── */}
      {adminTab === "create" && (
        <div className="adm-form-wrap">
          <div className="card adm-form-panel">
            <form onSubmit={createUser} style={{ display: "flex", flexDirection: "column", gap: "var(--space-xl)" }}>
              <div className="ch-section">
                <div className="ch-section-label">Данные пользователя</div>
                <div className="adm-form-grid">
                  <FormField label="Email">
                    <input
                      className="input"
                      name="email"
                      type="email"
                      placeholder="client@example.com"
                      value={adminUserForm.email}
                      onChange={(e) => setAdminUserForm((p) => ({ ...p, email: e.target.value }))}
                    />
                  </FormField>
                  <FormField label={adminUserForm.mode === "edit" ? "Пароль (оставьте пустым, чтобы не менять)" : "Пароль"}>
                    <input
                      className="input"
                      name="password"
                      type="password"
                      placeholder={adminUserForm.mode === "edit" ? "••••••••" : "Минимум 8 символов"}
                      value={adminUserForm.password}
                      onChange={(e) => setAdminUserForm((p) => ({ ...p, password: e.target.value }))}
                    />
                  </FormField>
                  <FormField label="ФИО">
                    <input
                      className="input"
                      name="full_name"
                      placeholder="Иван Иванов"
                      value={adminUserForm.full_name}
                      onChange={(e) => setAdminUserForm((p) => ({ ...p, full_name: e.target.value }))}
                    />
                  </FormField>
                  <FormField label="Bitrix User ID" hint="Необязательно — для OAuth через Bitrix24">
                    <input
                      className="input"
                      name="bitrix_user_id"
                      placeholder="123"
                      value={adminUserForm.bitrix_user_id}
                      onChange={(e) => setAdminUserForm((p) => ({ ...p, bitrix_user_id: e.target.value }))}
                    />
                  </FormField>
                </div>
              </div>

              <div className="ch-section">
                <div className="ch-section-divider" />
                <div className="ch-section-label">Роль и доступ</div>
                <div className="adm-form-grid">
                  <FormField label="Роль">
                    <select
                      className="select"
                      name="user_type"
                      value={adminUserForm.user_type}
                      onChange={(e) => setAdminUserForm((p) => ({ ...p, user_type: e.target.value }))}
                    >
                      <option value="client">Клиент</option>
                      <option value="employee">Сотрудник</option>
                    </select>
                  </FormField>
                  <FormField label="Теги (через запятую)" hint="Используются для управления доступом к дашбордам">
                    <input
                      className="input"
                      name="tags"
                      placeholder="отдел, проект"
                      value={adminUserForm.tags}
                      onChange={(e) => setAdminUserForm((p) => ({ ...p, tags: e.target.value }))}
                    />
                  </FormField>
                </div>
                <div className="adm-checkboxes">
                  <label className="adm-checkbox-label">
                    <input
                      type="checkbox"
                      name="is_admin"
                      checked={adminUserForm.is_admin}
                      onChange={(e) => setAdminUserForm((p) => ({ ...p, is_admin: e.target.checked }))}
                    />
                    <span>Права администратора</span>
                  </label>
                  <label className="adm-checkbox-label">
                    <input
                      type="checkbox"
                      name="is_active"
                      checked={adminUserForm.is_active}
                      onChange={(e) => setAdminUserForm((p) => ({ ...p, is_active: e.target.checked }))}
                    />
                    <span>Аккаунт активен</span>
                  </label>
                </div>
              </div>

              <div className="ch-form-actions">
                {adminUserForm.mode === "edit" && (
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => { resetAdminUserForm(); setAdminTab("list"); }}
                  >
                    Отмена
                  </button>
                )}
                <button type="submit" className="btn-primary">
                  {adminUserForm.mode === "edit" ? "Сохранить изменения" : "Создать пользователя"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
