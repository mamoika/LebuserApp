import { useCallback, useState, useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useAppData } from '../hooks/useAppData';
import DataError from './DataError';
import { supabase } from '../lib/supabaseClient';
import { useAuth } from '../context/AuthContext';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import { toastError, toastSuccess, toastWarn } from '../lib/toast';
import { getRouteColorByDisplay } from '../lib/visualSystem';
import {
  Archive,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Navigation2,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { Button } from '@holakirr/snow-ui';
import ServiceScheduleBuilder, {
  compactServiceScheduleSummary,
  serviceScheduleDaysSummary,
} from './ServiceScheduleBuilder';
import {
  effectiveRouteServiceRules,
  effectiveServiceRules,
  legacyScheduleRules,
  normalizeServiceRules,
  rulesWithClientTurnarounds,
} from '../lib/serviceSchedule';
import {
  DEFAULT_LAUNDRY_CATEGORIES,
  LAUNDRY_CATEGORIES,
  laundryCategoriesForClient,
  normalizeLaundryCategories,
} from '../lib/laundryCategories';
import {
  buildRouteGridSlots,
  moveRouteToGridPosition,
  paginateRouteGridSlots,
} from '../lib/routeGridLayout';
import { fitRoutePagesForPrint } from '../lib/routePrintLayout';
import WeeklyRoutePlanView from './WeeklyRoutePlanView';

function normalizeSearch(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function sortClientsByOrder(a, b) {
  const orderDiff = (a.sort_order ?? 9999) - (b.sort_order ?? 9999);
  if (orderDiff !== 0) return orderDiff;
  const nameDiff = String(a.name || '').localeCompare(String(b.name || ''), 'pl');
  if (nameDiff !== 0) return nameDiff;
  return String(a.id).localeCompare(String(b.id));
}

export function getClientMapsUrl(client) {
  if (client?.lat != null && client?.lng != null && client.lat !== '' && client.lng !== '') {
    return `https://www.google.com/maps/dir/?api=1&destination=${client.lat},${client.lng}`;
  }
  if (client?.address) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(client.address)}`;
  }
  return null;
}

// ---- Modals ----

const LABEL_STYLE = { fontSize: '11px', fontWeight: 600, color: 'rgba(60,60,67,0.5)', textTransform: 'uppercase', letterSpacing: '0.4px', marginBottom: '6px' };

function LaundryCategoryPicker({ value, onChange }) {
  const { t } = useTranslation();
  const selected = normalizeLaundryCategories(value, []);
  const toggle = code => {
    const next = selected.includes(code)
      ? selected.filter(item => item !== code)
      : [...selected, code];
    onChange(normalizeLaundryCategories(next, []));
  };

  return (
    <div className="client-laundry-category-picker">
      <div className="client-laundry-category-options" role="group" aria-label={t('clients.laundryOffer.title')}>
        {LAUNDRY_CATEGORIES.map(category => {
          const active = selected.includes(category.code);
          return (
            <button
              key={category.code}
              type="button"
              className={active ? 'active' : ''}
              aria-pressed={active}
              onClick={() => toggle(category.code)}
            >
              <span className={`laundry-type-badge type-${category.code}`}>{category.code}</span>
              {t(category.translationKey)}
            </button>
          );
        })}
      </div>
      <p className={selected.length ? '' : 'is-warning'}>
        {selected.length
          ? t('clients.laundryOffer.hint')
          : t('clients.laundryOffer.none')}
      </p>
    </div>
  );
}

function ArchivedClientsModal({
  clients,
  loading,
  restoringId,
  onRestore,
  onClose,
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language?.startsWith('de') ? 'de-DE' : 'pl-PL';

  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onClick={onClose}>
      <div className="ap-sheet client-archive-sheet" onClick={event => event.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <div className="client-archive-heading">
            <span className="client-archive-icon"><Archive size={20} aria-hidden="true" /></span>
            <div>
              <div className="ap-title">{t('clients.archive.title')}</div>
              <p>{t('clients.archive.hint')}</p>
            </div>
          </div>

          {loading ? (
            <div className="client-archive-empty">{t('clients.archive.loading')}</div>
          ) : clients.length === 0 ? (
            <div className="client-archive-empty">{t('clients.archive.empty')}</div>
          ) : (
            <div className="client-archive-list">
              {clients.map(client => (
                <article className="client-archive-item" key={client.id}>
                  <div>
                    <strong>{client.name}</strong>
                    <span>
                      {client.route_name || t('clients.archive.noRoute')}
                      {client.archived_at
                        ? ` · ${new Date(client.archived_at).toLocaleDateString(locale)}`
                        : ''}
                    </span>
                    {client.archived_by && (
                      <small>{t('clients.archive.by', { name: client.archived_by })}</small>
                    )}
                  </div>
                  <button
                    type="button"
                    className="ap-btn ap-btn-secondary"
                    onClick={() => onRestore(client)}
                    disabled={restoringId === client.id}
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    {restoringId === client.id
                      ? t('clients.archive.restoring')
                      : t('clients.archive.restore')}
                  </button>
                </article>
              ))}
            </div>
          )}

          <button type="button" className="ap-btn ap-btn-secondary" onClick={onClose}>
            {t('common.close')}
          </button>
        </div>
      </div>
    </div>
  );
}

function AddRouteModal({ onClose, onSave }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [serviceRules, setServiceRules] = useState(() => legacyScheduleRules('daily'));
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    if (!name.trim() || serviceRules.length === 0) return;
    setSaving(true);
    await onSave(name.trim(), serviceRules);
    setSaving(false);
  };

  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onClick={onClose}>
      <div className="ap-sheet" onClick={e => e.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'linear-gradient(145deg,#007AFF,#0055CC)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, boxShadow: '0 3px 10px rgba(0,122,255,0.3)' }}>🗺</div>
            <div className="ap-title" style={{ textAlign: 'left', fontSize: '19px' }}>{t('clients.newRoute')}</div>
          </div>

          <div style={LABEL_STYLE}>{t('clients.routeName')}</div>
          <input
            className="ap-input"
            value={name}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') onClose(); }}
            placeholder={t('clients.routeNamePlaceholder')}
            style={{ marginBottom: '12px' }}
            autoFocus
          />

          <div style={LABEL_STYLE}>{t('clients.servicePlan.routeDefault')}</div>
          <ServiceScheduleBuilder rules={serviceRules} onRulesChange={setServiceRules} />

          <div className="ap-btn-group">
            <button className="ap-btn ap-btn-primary" onClick={handleSave} disabled={saving || !name.trim() || serviceRules.length === 0}>
              {saving ? t('common.saving') : t('clients.addRoute')}
            </button>
            <button className="ap-btn ap-btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function EditRouteModal({ route, onClose, onSave, onDelete }) {
  const { t } = useTranslation();
  const [name, setName] = useState(route.name);
  const [serviceRules, setServiceRules] = useState(() => {
    const explicit = normalizeServiceRules(route.service_rules);
    return explicit.length ? explicit : legacyScheduleRules(route.schedule || 'other');
  });
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleSave = async () => {
    if (!name.trim() || serviceRules.length === 0) return;
    setSaving(true);
    await onSave(route.id, name.trim(), serviceRules);
    setSaving(false);
  };

  const handleDelete = async () => {
    if (!confirmDelete) { setConfirmDelete(true); return; }
    setSaving(true);
    await onDelete(route);
    setSaving(false);
  };

  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onClick={onClose}>
      <div className="ap-sheet" onClick={e => e.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'linear-gradient(145deg,#FF9500,#CC6600)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, boxShadow: '0 3px 10px rgba(255,149,0,0.3)' }}>✏️</div>
            <div className="ap-title" style={{ textAlign: 'left', fontSize: '19px' }}>{t('clients.editRoute')}</div>
          </div>

          <div style={LABEL_STYLE}>{t('clients.routeName')}</div>
          <input
            className="ap-input"
            value={name}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') onClose(); }}
            style={{ marginBottom: '12px' }}
            autoFocus
          />

          <div style={LABEL_STYLE}>{t('clients.servicePlan.routeDefault')}</div>
          <ServiceScheduleBuilder rules={serviceRules} onRulesChange={setServiceRules} />

          <div className="ap-btn-group">
            <button className="ap-btn ap-btn-primary" onClick={handleSave} disabled={saving || !name.trim() || serviceRules.length === 0}>
              {saving ? t('common.saving') : t('clients.saveChanges')}
            </button>
            <button className="ap-btn ap-btn-danger" onClick={handleDelete} disabled={saving}>
              {confirmDelete ? t('clients.confirmDeleteRoute') : t('clients.deleteRoute')}
            </button>
            <button className="ap-btn ap-btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function AddClientModal({ routes, defaultRouteId, onClose, onSave }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [routeId, setRouteId] = useState(defaultRouteId);
  const [scheduleMode, setScheduleMode] = useState('inherit');
  const [serviceRules, setServiceRules] = useState([]);
  const [laundryCategories, setLaundryCategories] = useState([...DEFAULT_LAUNDRY_CATEGORIES]);
  const [saving, setSaving] = useState(false);
  const selectedRoute = routes.find(route => Number(route.id) === Number(routeId));
  const inheritedRules = effectiveRouteServiceRules(selectedRoute);

  const handleSave = async () => {
    if (!name.trim() || (scheduleMode === 'custom' && serviceRules.length === 0)) return;
    setSaving(true);
    await onSave(name.trim(), routeId, scheduleMode, serviceRules, laundryCategories);
    setSaving(false);
  };

  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onClick={onClose}>
      <div className="ap-sheet client-editor-sheet" role="dialog" aria-modal="true" aria-labelledby="client-new-title" onClick={e => e.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'linear-gradient(145deg,#34C759,#25A244)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, boxShadow: '0 3px 10px rgba(52,199,89,0.3)' }}>👤</div>
            <div id="client-new-title" className="ap-title" style={{ textAlign: 'left', fontSize: '19px' }}>{t('clients.newClient')}</div>
          </div>

          <div style={LABEL_STYLE}>{t('clients.clientName')}</div>
          <input
            className="ap-input"
            aria-label={t('clients.clientName')}
            value={name}
            onChange={e => setName(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') handleSave(); if (e.key === 'Escape') onClose(); }}
            placeholder={t('clients.clientName')}
            style={{ marginBottom: '12px' }}
            autoFocus
          />

          <div style={LABEL_STYLE}>{t('clients.route')}</div>
          <select className="ap-input" aria-label={t('clients.route')} value={routeId} onChange={e => setRouteId(Number(e.target.value))} style={{ marginBottom: '12px' }}>
            {routes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>

          <div style={LABEL_STYLE}>{t('clients.servicePlan.clientPlan')}</div>
          <ServiceScheduleBuilder
            showMode
            showTurnaround
            mode={scheduleMode}
            rules={serviceRules}
            inheritedRules={inheritedRules}
            onModeChange={setScheduleMode}
            onRulesChange={setServiceRules}
          />

          <div style={LABEL_STYLE}>{t('clients.laundryOffer.title')}</div>
          <LaundryCategoryPicker value={laundryCategories} onChange={setLaundryCategories} />

          <div className="ap-btn-group">
            <button className="ap-btn ap-btn-primary" onClick={handleSave} disabled={saving || !name.trim() || (scheduleMode === 'custom' && serviceRules.length === 0)}>
              {saving ? t('common.saving') : t('clients.addClient')}
            </button>
            <button className="ap-btn ap-btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function EditClientModal({ client, clients, routes, onClose, onSave, onArchive, onMerge }) {
  const { t } = useTranslation();
  const [name, setName] = useState(client.name);
  const [routeId, setRouteId] = useState(client.route_id);
  const [lat, setLat] = useState(client.lat != null ? String(client.lat) : '');
  const [lng, setLng] = useState(client.lng != null ? String(client.lng) : '');
  const [scheduleMode, setScheduleMode] = useState(client.service_schedule_mode || 'inherit');
  const [serviceRules, setServiceRules] = useState(() => rulesWithClientTurnarounds(client));
  const [laundryCategories, setLaundryCategories] = useState(() => laundryCategoriesForClient(client, routes));
  const [saving, setSaving] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [confirmMerge, setConfirmMerge] = useState(false);
  const mergeTargets = clients
    .filter(c => c.id !== client.id)
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'pl'));
  const selectedRoute = routes.find(route => Number(route.id) === Number(routeId));
  const inheritedRules = effectiveRouteServiceRules(selectedRoute);

  const handleSave = async () => {
    if (!name.trim() || (scheduleMode === 'custom' && serviceRules.length === 0)) return;
    setSaving(true);
    await onSave({
      id: client.id,
      name: name.trim(),
      routeId: Number(routeId),
      lat,
      lng,
      scheduleMode,
      serviceRules,
      laundryCategories,
      oldName: client.name,
      oldRouteId: client.route_id,
    });
    setSaving(false);
  };

  const handleArchive = async () => {
    if (!confirmArchive) { setConfirmArchive(true); return; }
    setSaving(true);
    await onArchive(client);
    setSaving(false);
  };

  const handleMerge = async () => {
    if (!mergeTargetId) return;
    if (!confirmMerge) { setConfirmMerge(true); return; }
    setSaving(true);
    await onMerge(client, mergeTargetId);
    setSaving(false);
  };

  return (
    <div className="ap-overlay" style={{ display: 'flex' }} onClick={onClose}>
      <div className="ap-sheet client-editor-sheet" role="dialog" aria-modal="true" aria-labelledby="client-edit-title" onClick={e => e.stopPropagation()}>
        <div className="ap-handle" />
        <div className="ap-content">
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '20px' }}>
            <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: 'linear-gradient(145deg,#FF9500,#CC6600)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '20px', flexShrink: 0, boxShadow: '0 3px 10px rgba(255,149,0,0.3)' }}>✏️</div>
            <div>
              <div id="client-edit-title" className="ap-title" style={{ textAlign: 'left', fontSize: '19px', marginBottom: '1px' }}>{t('clients.editClient')}</div>
              <div style={{ fontSize: '12px', color: 'rgba(60,60,67,0.5)' }}>{client.name}</div>
            </div>
          </div>

          <div style={LABEL_STYLE}>{t('clients.clientName')}</div>
          <input className="ap-input" aria-label={t('clients.clientName')} value={name} onChange={e => setName(e.target.value)} style={{ marginBottom: '12px' }} autoFocus />

          <div style={LABEL_STYLE}>{t('clients.route')}</div>
          <select className="ap-input" aria-label={t('clients.route')} value={routeId} onChange={e => setRouteId(Number(e.target.value))} style={{ marginBottom: '12px' }}>
            {routes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
            <div>
              <div style={LABEL_STYLE}>{t('clients.lat')}</div>
              <input className="ap-input" aria-label={t('clients.lat')} value={lat} onChange={e => setLat(e.target.value)} placeholder="52.2297" inputMode="decimal" />
            </div>
            <div>
              <div style={LABEL_STYLE}>{t('clients.lng')}</div>
              <input className="ap-input" aria-label={t('clients.lng')} value={lng} onChange={e => setLng(e.target.value)} placeholder="21.0122" inputMode="decimal" />
            </div>
          </div>

          <div style={LABEL_STYLE}>{t('clients.servicePlan.clientPlan')}</div>
          <ServiceScheduleBuilder
            showMode
            showTurnaround
            mode={scheduleMode}
            rules={serviceRules}
            inheritedRules={inheritedRules}
            onModeChange={setScheduleMode}
            onRulesChange={setServiceRules}
          />

          <div style={LABEL_STYLE}>{t('clients.laundryOffer.title')}</div>
          <LaundryCategoryPicker value={laundryCategories} onChange={setLaundryCategories} />

          <div className="ap-btn-group">
            <button className="ap-btn ap-btn-primary" onClick={handleSave} disabled={saving || !name.trim() || (scheduleMode === 'custom' && serviceRules.length === 0)}>
              {saving ? t('common.saving') : t('clients.saveChanges')}
            </button>
            <button className="ap-btn ap-btn-danger" onClick={handleArchive} disabled={saving}>
              {confirmArchive ? t('clients.archive.confirm') : t('clients.archive.action')}
            </button>
            <button className="ap-btn ap-btn-secondary" onClick={onClose} disabled={saving}>{t('common.cancel')}</button>
          </div>

          <div style={{ marginTop: '14px', padding: '12px', borderRadius: '14px', background: 'rgba(255,149,0,0.08)', border: '1px solid rgba(255,149,0,0.22)' }}>
            <div style={{ fontSize: '13px', fontWeight: 800, color: '#B45309', marginBottom: '4px' }}>{t('clients.mergeDuplicateTitle')}</div>
            <div style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.35, marginBottom: '10px' }}>{t('clients.mergeDuplicateHint')}</div>
            <select
              className="ap-input"
              value={mergeTargetId}
              onChange={e => { setMergeTargetId(e.target.value); setConfirmMerge(false); }}
              style={{ marginBottom: '10px' }}
            >
              <option value="">{t('clients.mergeSelectTarget')}</option>
              {mergeTargets.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <button className="ap-btn" onClick={handleMerge} disabled={saving || !mergeTargetId} style={{ color: '#B45309', background: '#fff' }}>
              {confirmMerge ? t('clients.confirmMergeDuplicate') : t('clients.mergeDuplicate')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}



// ---- Main component ----

function routeCardId(routeId) {
  return `clients-route-${routeId}`;
}

function ClientsRoutesBoard({ dataOverride = null, highlightedRouteId = null }) {
  const { t, i18n } = useTranslation();
  const appData = useAppData();
  const rawData = dataOverride || appData;
  const { canEditModule, user, sessionToken } = useAuth();
  const canManageClients = canEditModule('clients');
  const { clients, routes, loading, error, refetch } = rawData;

  const [localClients, setLocalClients] = useState([]);
  const [localRoutes, setLocalRoutes] = useState([]);
  const [clientSearch, setClientSearch] = useState('');
  const [printGeneratedAt, setPrintGeneratedAt] = useState(() => new Date());
  const [draggingRouteId, setDraggingRouteId] = useState(null);
  const [routeDropPosition, setRouteDropPosition] = useState(null);
  const [savingLayout, setSavingLayout] = useState(false);

  const [addRouteOpen, setAddRouteOpen] = useState(false);
  const [editRouteModal, setEditRouteModal] = useState(null);
  const [addClientForRoute, setAddClientForRoute] = useState(null);
  const [editClient, setEditClient] = useState(null);
  const [clientArchiveOpen, setClientArchiveOpen] = useState(false);
  const [archivedClients, setArchivedClients] = useState([]);
  const [archiveLoading, setArchiveLoading] = useState(false);
  const [restoringClientId, setRestoringClientId] = useState(null);
  const savingOrderRef = useRef(false);
  const clientRefs = useRef(new Map());

  const normalizedClientSearch = normalizeSearch(clientSearch);
  const hasClientSearch = normalizedClientSearch.length > 0;
  const routeOrderById = new Map(
    [...localRoutes]
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      .map((route, index) => [route.id, index])
  );
  const matchingClientIds = new Set(
    hasClientSearch
      ? localClients
        .filter(client => normalizeSearch(client.name).includes(normalizedClientSearch))
        .map(client => client.id)
      : []
  );
  const firstMatchingClientId = hasClientSearch
    ? [...localClients]
      .filter(client => matchingClientIds.has(client.id))
      .sort((a, b) => {
        const routeDiff = (routeOrderById.get(a.route_id) ?? 9999) - (routeOrderById.get(b.route_id) ?? 9999);
        if (routeDiff !== 0) return routeDiff;
        return sortClientsByOrder(a, b);
      })[0]?.id
    : null;

  useEffect(() => {
    if (savingOrderRef.current) return;
    setLocalClients(clients);
  }, [clients]);

  useEffect(() => {
    setLocalRoutes(routes);
  }, [routes]);

  useEffect(() => {
    const preparePrintLayout = () => fitRoutePagesForPrint(document);
    const printMedia = window.matchMedia?.('print');
    const handlePrintMediaChange = event => {
      if (event.matches) preparePrintLayout();
    };

    window.addEventListener('beforeprint', preparePrintLayout);
    if (printMedia?.addEventListener) {
      printMedia.addEventListener('change', handlePrintMediaChange);
    } else {
      printMedia?.addListener?.(handlePrintMediaChange);
    }

    return () => {
      window.removeEventListener('beforeprint', preparePrintLayout);
      if (printMedia?.removeEventListener) {
        printMedia.removeEventListener('change', handlePrintMediaChange);
      } else {
        printMedia?.removeListener?.(handlePrintMediaChange);
      }
    };
  }, []);

  useEffect(() => {
    if (!firstMatchingClientId) return undefined;
    const timeoutId = window.setTimeout(() => {
      clientRefs.current.get(firstMatchingClientId)?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
        inline: 'nearest',
      });
    }, 120);
    return () => window.clearTimeout(timeoutId);
  }, [firstMatchingClientId, normalizedClientSearch]);

  if (loading) return <div className="loader">{t('schedule.loadingData')}</div>;
  if (error) return <DataError onRetry={refetch} />;

  // ---- Route actions ----

  const handleAddRoute = async (name, serviceRules) => {
    try {
      const maxSort = routes.length > 0 ? Math.max(...routes.map(r => r.sort_order ?? 0)) : 0;
      const { data, error } = await supabase.rpc('admin_create_route_with_service_rules', {
        p_session_token: sessionToken,
        p_name: name,
        p_rules: normalizeServiceRules(serviceRules),
        p_sort_order: maxSort + 1,
        p_is_workwear: false,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setAddRouteOpen(false);
      refetch();
    } catch (err) {
      toastError(t('clients.errAddRoute') + ' ' + err.message);
    }
  };

  const handleSaveRoute = async (routeId, name, serviceRules) => {
    try {
      const { data, error } = await supabase.rpc('admin_update_route_with_service_rules', {
        p_session_token: sessionToken,
        p_route_id: routeId,
        p_name: name,
        p_rules: normalizeServiceRules(serviceRules),
        p_is_workwear: false,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setEditRouteModal(null);
      refetch();
    } catch (err) {
      toastError(t('clients.errSaveRoute') + ' ' + err.message);
    }
  };

  const handleDeleteRoute = async (route) => {
    const hasClients = localClients.some(c => c.route_id === route.id);
    if (hasClients) {
      toastWarn(t('clients.routeHasClients'));
      return;
    }
    try {
      const { data, error } = await supabase.rpc('admin_delete_route', {
        p_session_token: sessionToken,
        p_route_id: route.id,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setEditRouteModal(null);
      refetch();
    } catch (err) {
      toastError(t('clients.errDeleteRoute') + ' ' + err.message);
    }
  };

  const moveRoute = async (route, direction) => {
    const sorted = [...localRoutes].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    const idx = sorted.findIndex(r => r.id === route.id);
    if (idx < 0) return;
    const newIdx = idx + direction;
    if (newIdx < 0 || newIdx >= sorted.length) return;

    const swapped = [...sorted];
    [swapped[idx], swapped[newIdx]] = [swapped[newIdx], swapped[idx]];

    const updates = swapped.map((r, i) => ({ id: r.id, sort_order: i + 1 }));

    try {
      const { data, error } = await supabase.rpc('admin_reorder_routes', {
        p_session_token: sessionToken,
        p_updates: updates,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      refetch();
    } catch (err) {
      toastError(t('clients.errSaveOrder') + ' ' + err.message);
    }
  };

  const moveRouteCard = async (routeId, targetPosition) => {
    if (!routeId || savingLayout) return;

    const selectedRoute = localRoutes.find(route => route.id === routeId);
    const selectedSlot = buildRouteGridSlots(localRoutes)
      .find(slot => slot.route?.id === routeId);
    if (!selectedRoute || !selectedSlot) return;
    if (selectedSlot.position === targetPosition) return;

    const previousRoutes = localRoutes;
    const nextRoutes = moveRouteToGridPosition(
      localRoutes,
      routeId,
      targetPosition,
    );
    setLocalRoutes(nextRoutes);
    setSavingLayout(true);

    try {
      const { data, error } = await supabase.rpc('admin_move_route_card', {
        p_session_token: sessionToken,
        p_route_id: routeId,
        p_target_position: targetPosition,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      await refetch();
    } catch (err) {
      setLocalRoutes(previousRoutes);
      toastError(t('clients.errSaveLayout') + ' ' + err.message);
      await refetch();
    } finally {
      setSavingLayout(false);
    }
  };

  const clearRouteDrag = () => {
    setDraggingRouteId(null);
    setRouteDropPosition(null);
  };

  const handleRouteDragStart = (event, routeId) => {
    if (!canManageClients || savingLayout) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', String(routeId));
    setDraggingRouteId(routeId);
  };

  const handleRouteDragOver = (event, position) => {
    if (!draggingRouteId || savingLayout) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    setRouteDropPosition(position);
  };

  const handleRouteDrop = (event, position) => {
    event.preventDefault();
    const transferredRouteId = event.dataTransfer.getData('text/plain');
    const draggedRoute = localRoutes.find(route =>
      String(route.id) === String(draggingRouteId || transferredRouteId)
    );
    clearRouteDrag();
    if (draggedRoute) moveRouteCard(draggedRoute.id, position);
  };

  // ---- Client actions ----

  const handleAddClient = async (name, routeId, scheduleMode, serviceRules, laundryCategories) => {
    const duplicate = clients.some(c => c.name.trim().toLowerCase() === name.toLowerCase());
    if (duplicate) { toastWarn(t('clients.clientExists')); return; }
    try {
      const { data, error } = await supabase.rpc('admin_insert_client_with_service_rules', {
        p_session_token: sessionToken,
        p_name: name,
        p_route_id: routeId,
        p_mode: scheduleMode,
        p_rules: scheduleMode === 'custom' ? normalizeServiceRules(serviceRules) : [],
        p_laundry_categories: normalizeLaundryCategories(laundryCategories, []),
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (!data?.id) throw new Error(t('clients.servicePlan.missingClientId'));
      setAddClientForRoute(null);
      refetch();
    } catch (err) {
      toastError(t('clients.errAddClient') + ' ' + err.message);
    }
  };

  const handleSaveClient = async ({
    id,
    name,
    routeId,
    lat,
    lng,
    scheduleMode,
    serviceRules,
    laundryCategories,
  }) => {
    const duplicate = clients.some(c => c.name.trim().toLowerCase() === name.toLowerCase() && c.id !== id);
    if (duplicate) { toastWarn(t('clients.clientExists')); return; }

    const parsedLat = lat !== '' ? parseFloat(String(lat).replace(',', '.')) : null;
    const parsedLng = lng !== '' ? parseFloat(String(lng).replace(',', '.')) : null;

    try {
      // Update klienta + kaskada client_name w entries (gdy zmiana nazwy) — w jednym RPC
      const { data, error: clientErr } = await supabase.rpc('admin_update_client_with_service_rules', {
        p_session_token: sessionToken,
        p_id: id,
        p_name: name,
        p_route_id: routeId,
        p_lat: !isNaN(parsedLat) ? parsedLat : null,
        p_lng: !isNaN(parsedLng) ? parsedLng : null,
        p_mode: scheduleMode,
        p_rules: scheduleMode === 'custom' ? normalizeServiceRules(serviceRules) : [],
        p_laundry_categories: normalizeLaundryCategories(laundryCategories, []),
      });
      if (clientErr) throw clientErr;
      if (data?.error) throw new Error(data.error);

      setEditClient(null);
      refetch();
    } catch (err) {
      toastError(t('clients.errSaveClient') + ' ' + err.message);
    }
  };

  const handleArchiveClient = async (client) => {
    try {
      const { data, error } = await supabase.rpc('admin_archive_client', {
        p_session_token: sessionToken,
        p_id: client.id,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toastSuccess(t('clients.archive.archived', { name: client.name }));
      setEditClient(null);
      refetch();
    } catch (err) {
      toastError(t('clients.archive.error') + ' ' + err.message);
    }
  };

  const openClientArchive = async () => {
    setClientArchiveOpen(true);
    setArchiveLoading(true);
    try {
      const { data, error } = await supabase.rpc('admin_get_archived_clients', {
        p_session_token: sessionToken,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setArchivedClients(data?.clients || []);
    } catch (err) {
      toastError(t('clients.archive.loadError') + ' ' + err.message);
    } finally {
      setArchiveLoading(false);
    }
  };

  const restoreArchivedClient = async client => {
    setRestoringClientId(client.id);
    try {
      const { data, error } = await supabase.rpc('admin_restore_client', {
        p_session_token: sessionToken,
        p_id: client.id,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setArchivedClients(current => current.filter(item => item.id !== client.id));
      toastSuccess(t('clients.archive.restored', { name: client.name }));
      await refetch();
    } catch (err) {
      toastError(t('clients.archive.restoreError') + ' ' + err.message);
    } finally {
      setRestoringClientId(null);
    }
  };

  const handleMergeClient = async (sourceClient, targetClientId) => {
    try {
      const { data, error } = await supabase.rpc('admin_merge_clients', {
        p_session_token: sessionToken,
        p_source_client_id: sourceClient.id,
        p_target_client_id: targetClientId,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      const target = clients.find(c => c.id === targetClientId);
      toastSuccess(t('clients.mergeDone', { source: sourceClient.name, target: target?.name || '' }));
      setEditClient(null);
      refetch();
    } catch (err) {
      toastError(t('clients.errMergeClient') + ' ' + err.message);
    }
  };

  // ---- Drag & Drop ----

  const onDragEnd = async (result) => {
    if (!canManageClients) return;
    const { source, destination, draggableId } = result;
    if (!destination) return;
    if (source.droppableId === destination.droppableId && source.index === destination.index) return;

    const sourceRouteId = parseInt(source.droppableId.replace('route-', ''));
    const destRouteId = parseInt(destination.droppableId.replace('route-', ''));
    const clientToMove = localClients.find(c => c.id === draggableId);
    if (!clientToMove) return;

    const rest = localClients.filter(c => c.id !== draggableId);

    const previousClients = localClients;
    let toUpdate;
    let newLocalClients;

    if (sourceRouteId === destRouteId) {
      // Reorder w tej samej trasie
      const routeClients = rest
        .filter(c => c.route_id === sourceRouteId)
        .sort(sortClientsByOrder);
      routeClients.splice(destination.index, 0, { ...clientToMove });
      const reordered = routeClients.map((c, i) => ({ ...c, sort_order: i + 1 }));

      newLocalClients = [...rest.filter(c => c.route_id !== sourceRouteId), ...reordered];
      toUpdate = reordered.map(c => ({ id: c.id, route_id: c.route_id, sort_order: c.sort_order }));
    } else {
      // Przeniesienie między trasami
      const sourceClients = rest
        .filter(c => c.route_id === sourceRouteId)
        .sort(sortClientsByOrder)
        .map((c, i) => ({ ...c, sort_order: i + 1 }));

      const destClients = rest
        .filter(c => c.route_id === destRouteId)
        .sort(sortClientsByOrder);
      destClients.splice(destination.index, 0, { ...clientToMove, route_id: destRouteId });
      const destClientsOrdered = destClients.map((c, i) => ({ ...c, sort_order: i + 1 }));

      newLocalClients = [
        ...rest.filter(c => c.route_id !== sourceRouteId && c.route_id !== destRouteId),
        ...sourceClients,
        ...destClientsOrdered,
      ];
      toUpdate = [
        ...sourceClients.map(c => ({ id: c.id, route_id: c.route_id, sort_order: c.sort_order })),
        ...destClientsOrdered.map(c => ({ id: c.id, route_id: c.route_id, sort_order: c.sort_order })),
      ];
    }

    savingOrderRef.current = true;
    setLocalClients(newLocalClients);

    try {
      const { data, error } = await supabase.rpc('admin_reorder_clients', {
        p_session_token: sessionToken,
        p_updates: toUpdate,
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      await refetch();
    } catch (err) {
      setLocalClients(previousClients);
      toastError(t('clients.errSaveOrder') + ' ' + err.message);
      await refetch();
    } finally {
      savingOrderRef.current = false;
    }
  };

  // ---- Render ----

  const handlePrint = () => {
    flushSync(() => setPrintGeneratedAt(new Date()));
    const previousTitle = document.title;
    document.title = '';
    try {
      window.print();
    } finally {
      document.title = previousTitle;
    }
  };

  const sortedRoutes = [...localRoutes].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  const routeGridSlots = buildRouteGridSlots(localRoutes);
  const routeGridPages = paginateRouteGridSlots(routeGridSlots);
  const lastPrintableRoutePageIndex = routeGridPages.reduce(
    (lastIndex, pageSlots, pageIndex) => (
      pageSlots.some(slot => slot.route) ? pageIndex : lastIndex
    ),
    0,
  );

  const renderRouteCol = route => {
    const routeClients = localClients
      .filter(c => c.route_id === route.id)
      .sort(sortClientsByOrder);
    const routeHasSearchMatch = hasClientSearch && routeClients.some(client => matchingClientIds.has(client.id));
    const displayNum = sortedRoutes.findIndex(r => r.id === route.id) + 1;
    const routeColor = getRouteColorByDisplay(displayNum);
    const routeServiceSummary = compactServiceScheduleSummary(
      effectiveRouteServiceRules(route),
      t,
    );
    return (
      <div
        id={routeCardId(route.id)}
        key={route.id}
        className={`col route-card ${routeHasSearchMatch ? 'has-search-match' : ''} ${draggingRouteId === route.id ? 'is-route-dragging' : ''} ${Number(highlightedRouteId) === Number(route.id) ? 'is-plan-target' : ''}`}
        tabIndex={-1}
        style={{
          '--route-color': routeColor,
          borderTopColor: routeColor,
          borderColor: routeHasSearchMatch ? 'var(--accent)' : undefined,
          boxShadow: routeHasSearchMatch ? '0 0 0 2px rgba(0,122,255,0.18), 0 10px 24px rgba(0,0,0,0.08)' : undefined,
        }}
      >
        <div className="col-header route-card-header">
          {canManageClients && (
            <span
              className="route-card-drag-handle"
              draggable={!savingLayout}
              onDragStart={event => handleRouteDragStart(event, route.id)}
              onDragEnd={clearRouteDrag}
              title={t('clients.layout.dragHandle', { name: route.name })}
              aria-label={t('clients.layout.dragHandle', { name: route.name })}
              role="button"
              tabIndex={0}
            >
              <GripVertical size={16} aria-hidden="true" />
            </span>
          )}
          <span className="route-id-badge" style={{ background: routeColor }}>T{displayNum}</span>

          <div className="route-card-heading">
            <span
              className="route-title"
              style={{ color: routeColor, cursor: canManageClients ? 'pointer' : 'default' }}
              onDoubleClick={() => canManageClients && setEditRouteModal(route)}
            >
              {route.name}
            </span>
          </div>

          <div className="route-card-controls">
            <span className="route-service-summary" title={routeServiceSummary}>
              {routeServiceSummary}
            </span>
            {canManageClients && (
              <div className="route-header-actions">
                <button
                  type="button"
                  className="edit-icon route-order-button"
                  onClick={() => moveRoute(route, -1)}
                  title={t('clients.moveUp')}
                  aria-label={t('clients.moveUp')}
                  disabled={displayNum === 1}
                >
                  <ChevronLeft size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="edit-icon route-order-button"
                  onClick={() => moveRoute(route, 1)}
                  title={t('clients.moveDown')}
                  aria-label={t('clients.moveDown')}
                  disabled={displayNum === sortedRoutes.length}
                >
                  <ChevronRight size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="edit-icon route-edit-button"
                  onClick={() => setEditRouteModal(route)}
                  title={t('clients.editRoute')}
                  aria-label={t('clients.editRoute')}
                >
                  <Pencil size={13} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        </div>

        <Droppable droppableId={`route-${route.id}`}>
          {(provided, snapshot) => (
            <div
              ref={provided.innerRef}
              {...provided.droppableProps}
              className="sortable-list"
              style={{ minHeight: '40px', background: snapshot.isDraggingOver ? 'rgba(0,0,0,0.02)' : 'transparent', borderRadius: '8px' }}
            >
              {routeClients.length === 0 ? (
                <div style={{ color: 'var(--text-quaternary)', fontSize: '12px', textAlign: 'center', margin: '10px 0' }}>{t('clients.noClients')}</div>
              ) : (
                routeClients.map((client, index) => {
                  const clientRules = effectiveServiceRules(client, routes);
                  const hasGps = Boolean(client.lat && client.lng);
                  const navUrl = getClientMapsUrl(client);

                  const handleRowClick = (e) => {
                    if (e.target.closest('button, a, input, select, .edit-icon, .drag-handle')) return;
                    if (canManageClients) return;
                    if (navUrl) {
                      window.open(navUrl, '_blank', 'noopener,noreferrer');
                    } else {
                      toastWarn(t('clients.noGpsWarning', { name: client.name }));
                    }
                  };

                  return (
                  <Draggable key={client.id} draggableId={client.id} index={index} isDragDisabled={!canManageClients}>
                    {(provided, snapshot) => (
                      <div
                        ref={(node) => {
                          provided.innerRef(node);
                          if (node) clientRefs.current.set(client.id, node);
                          else clientRefs.current.delete(client.id);
                        }}
                        {...provided.draggableProps}
                        {...provided.dragHandleProps}
                        className={`tag-client ${canManageClients ? 'draggable' : 'is-navigable'} ${hasClientSearch && matchingClientIds.has(client.id) ? 'is-search-match' : ''} ${hasClientSearch && !matchingClientIds.has(client.id) ? 'is-search-dimmed' : ''}`}
                        title={!canManageClients && navUrl ? t('clients.navigateToClient') : client.name}
                        onClick={handleRowClick}
                        style={{
                          ...provided.draggableProps.style,
                          boxShadow: snapshot.isDragging ? '0 5px 15px rgba(0,0,0,0.1)' : 'none',
                          opacity: snapshot.isDragging ? 0.9 : 1,
                          cursor: canManageClients ? undefined : (navUrl ? 'pointer' : 'default'),
                        }}
                      >
                        {canManageClients && <span className="drag-handle">⠿</span>}
                        <span className="client-order">{index + 1}</span>
                        <span className="client-details">
                          <span className="client-name">{client.name}</span>
                          {(client.service_schedule_mode || 'inherit') !== 'inherit' && (
                            <span
                              className="client-service-badge"
                              title={client.service_schedule_mode === 'disabled'
                                ? t('clients.servicePlan.mode.disabled')
                                : serviceScheduleDaysSummary(clientRules, t)}
                            >
                              {client.service_schedule_mode === 'disabled'
                                ? t('clients.servicePlan.offShort')
                                : serviceScheduleDaysSummary(clientRules, t)}
                            </span>
                          )}
                        </span>
                        <span
                          className={hasGps ? 'gps-dot ok' : 'gps-dot missing'}
                          title={hasGps ? t('clients.hasGps') : t('clients.noGps')}
                          onClick={(e) => {
                            if (navUrl) {
                              e.stopPropagation();
                              window.open(navUrl, '_blank', 'noopener,noreferrer');
                            }
                          }}
                          style={{ cursor: navUrl ? 'pointer' : 'default' }}
                        />
                        {navUrl ? (
                          <a
                            href={navUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="client-nav-btn"
                            title={t('clients.navigateToClient')}
                            onClick={(e) => e.stopPropagation()}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: '24px',
                              height: '24px',
                              borderRadius: '6px',
                              background: 'rgba(52, 199, 89, 0.12)',
                              color: '#34C759',
                              marginLeft: '6px',
                              textDecoration: 'none',
                              flexShrink: 0,
                            }}
                          >
                            <Navigation2 size={13} aria-hidden="true" />
                          </a>
                        ) : (
                          <span
                            className="client-nav-btn is-disabled"
                            title={t('clients.noGps')}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: '24px',
                              height: '24px',
                              borderRadius: '6px',
                              color: 'var(--text-tertiary)',
                              opacity: 0.35,
                              marginLeft: '6px',
                              flexShrink: 0,
                            }}
                          >
                            <Navigation2 size={13} aria-hidden="true" />
                          </span>
                        )}
                        {canManageClients && (
                          <button type="button" className="edit-icon" style={{ marginLeft: '8px' }} aria-label={`${t('clients.editClient')} · ${client.name}`} onClick={() => setEditClient(client)}>{t('clients.edit')}</button>
                        )}
                      </div>
                    )}
                  </Draggable>
                  );
                })
              )}
              {provided.placeholder}
            </div>
          )}
        </Droppable>

        <div className="route-card-fill" style={{ flex: 1 }} />
        <div className="divider route-card-footer-divider" style={{ margin: '8px 0' }} />
        {canManageClients && (
          <button className="add-btn" onClick={() => setAddClientForRoute(route.id)}>{t('clients.addClientBtn')}</button>
        )}
      </div>
    );
  };

  return (
    <DragDropContext onDragEnd={onDragEnd}>
      <div className="clients-routes-view">
        <header className="transport-page-header snow print-hide">
          <div className="transport-page-toolbar clients-header-toolbar">
            <div className="min-w-0">
              <p className="transport-page-kicker">{t('pages.transportKicker')}</p>
              <h1 className="transport-page-title">{t('pages.clients.title')}</h1>
              <p className="clients-header-subtitle">{t('pages.clients.subtitle')}</p>
            </div>
            <div className="clients-header-controls">
              <div className="clients-header-search relative flex h-11 min-w-0 items-center">
                <Search size={16} aria-hidden="true" className="pointer-events-none absolute start-4 text-black-40" />
                <input
                  value={clientSearch}
                  onChange={e => setClientSearch(e.target.value)}
                  className="h-full w-full rounded-[12px] bg-background-1 ps-10 pe-10 text-14 outline-none inset-ring inset-ring-black-10 transition-shadow placeholder:text-black-40 focus:ring-4 focus:ring-primary/25"
                  placeholder={t('clients.searchClient')}
                  aria-label={t('clients.searchClient')}
                  autoComplete="off"
                />
                {clientSearch && (
                  <button
                    type="button"
                    className="absolute end-2 flex size-7 cursor-pointer items-center justify-center rounded-full text-text-secondary hover:bg-black-4 focus-ring"
                    onClick={() => setClientSearch('')}
                    aria-label={t('clients.clearSearch')}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="clients-header-actions flex min-w-0 flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="md"
                  onClick={handlePrint}
                  title={t('clients.printTitle')}
                  startContent={<Printer size={15} aria-hidden="true" />}
                >
                  {t('clients.print')}
                </Button>
                {canManageClients && (
                  <>
                    <Button
                      variant="outline"
                      size="md"
                      onClick={openClientArchive}
                      startContent={<Archive size={15} aria-hidden="true" />}
                    >
                      {t('clients.archive.open')}
                    </Button>
                    <Button
                      variant="filled"
                      size="md"
                      className="clients-header-primary"
                      onClick={() => setAddRouteOpen(true)}
                      startContent={<Plus size={15} aria-hidden="true" />}
                    >
                      {t('clients.newRouteBtn')}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        </header>

        <div className="snow print-hide mb-4 flex flex-wrap items-center justify-between gap-2 text-12 text-text-secondary">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {canManageClients && (
              <>
                <span>{t('clients.dragHint')}</span>
                <span aria-hidden="true" className="text-black-20">·</span>
              </>
            )}
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2 rounded-full bg-green" />
              {t('clients.hasGps')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2 rounded-full bg-orange" />
              {t('clients.noGps')}
            </span>
          </p>
          <div role="status" className="empty:absolute">
            {hasClientSearch && (
              <span
                className={`block rounded-full px-3 py-1 font-semibold ${matchingClientIds.size === 0
                  ? 'bg-orange/15 text-[color-mix(in_srgb,var(--color-orange),var(--color-black)_30%)]'
                  : 'bg-primary/10 text-primary'}`}
              >
                {matchingClientIds.size === 0
                  ? t('clients.searchNoResults')
                  : t('clients.searchResults', { count: matchingClientIds.size })}
              </span>
            )}
          </div>
        </div>

        <div className="clients-route-grid-scroll">
          <div className={`app-grid clients-route-grid ${draggingRouteId ? 'is-route-dragging' : ''}`}>
            {routeGridPages.map((pageSlots, pageIndex) => {
              const maxClientsOnPage = pageSlots.reduce((maxCount, slot) => {
                if (!slot.route) return maxCount;
                const routeClientCount = localClients.filter(
                  client => client.route_id === slot.route.id,
                ).length;
                return Math.max(maxCount, routeClientCount);
              }, 0);

              return (
                <div
                  className={`route-grid-page ${maxClientsOnPage > 18 ? 'is-print-dense' : ''} ${maxClientsOnPage > 26 ? 'is-print-extra-dense' : ''} ${pageSlots.some(slot => slot.route) ? '' : 'is-print-empty'} ${pageIndex === lastPrintableRoutePageIndex ? 'is-last-print-page' : ''}`}
                  key={`route-grid-page-${pageIndex + 1}`}
                  data-print-max-clients={maxClientsOnPage}
                  style={{
                    '--print-route-count': Math.max(
                      1,
                      pageSlots.filter(slot => slot.route).length,
                    ),
                    '--print-max-client-count': maxClientsOnPage,
                  }}
                >
                <div className="route-print-header">
                  <div className="route-print-brand">
                    <strong>LEBUSER App</strong>
                    <span>{window.location.href}</span>
                  </div>
                  <div className="route-print-meta">
                    <span>
                      <strong>{t('clients.printDate')}:</strong>{' '}
                      {printGeneratedAt.toLocaleString(i18n.resolvedLanguage === 'de' ? 'de-DE' : 'pl-PL', {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </span>
                    <span>
                      <strong>{t('clients.printedBy')}:</strong>{' '}
                      {user?.name || user?.username || '—'}
                    </span>
                  </div>
                </div>
                {pageSlots.map(slot => (
                  <div
                    key={`slot-${slot.position}`}
                    className={`route-grid-slot ${slot.route ? '' : 'is-print-empty-slot'} ${routeDropPosition === slot.position ? 'is-drop-target' : ''}`}
                    onDragEnter={event => handleRouteDragOver(event, slot.position)}
                    onDragOver={event => handleRouteDragOver(event, slot.position)}
                    onDrop={event => handleRouteDrop(event, slot.position)}
                  >
                    {slot.route
                      ? renderRouteCol(slot.route)
                      : (
                        <div
                          className="route-grid-spacer"
                          aria-label={draggingRouteId
                            ? t('clients.layout.emptySlot', { position: slot.position })
                            : undefined}
                          aria-hidden={!draggingRouteId}
                        >
                          {draggingRouteId && (
                            <>
                              <span>{slot.position}</span>
                              {t('clients.layout.empty')}
                            </>
                          )}
                        </div>
                      )}
                  </div>
                ))}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {addRouteOpen && (
        <AddRouteModal onClose={() => setAddRouteOpen(false)} onSave={handleAddRoute} />
      )}

      {editRouteModal && (
        <EditRouteModal
          route={editRouteModal}
          onClose={() => setEditRouteModal(null)}
          onSave={handleSaveRoute}
          onDelete={handleDeleteRoute}
        />
      )}

      {addClientForRoute !== null && (
        <AddClientModal
          routes={routes}
          defaultRouteId={addClientForRoute}
          onClose={() => setAddClientForRoute(null)}
          onSave={handleAddClient}
        />
      )}

      {editClient && (
        <EditClientModal
          client={editClient}
          clients={clients}
          routes={routes}
          onClose={() => setEditClient(null)}
          onSave={handleSaveClient}
          onArchive={handleArchiveClient}
          onMerge={handleMergeClient}
        />
      )}

      {clientArchiveOpen && (
        <ArchivedClientsModal
          clients={archivedClients}
          loading={archiveLoading}
          restoringId={restoringClientId}
          onRestore={restoreArchivedClient}
          onClose={() => setClientArchiveOpen(false)}
        />
      )}

    </DragDropContext>
  );
}

export default function ClientsRoutesView() {
  const { user, canEditModule } = useAuth();
  const { t } = useTranslation();
  const isDriverOnly = user?.role === 'driver' && !canEditModule('clients');
  const [driverDirectory, setDriverDirectory] = useState(null);
  const [highlightedRouteId, setHighlightedRouteId] = useState(null);
  const highlightTimerRef = useRef(null);

  const handlePlanLoad = useCallback((plan) => {
    setDriverDirectory({
      clients: plan.clients || [],
      routes: plan.routes || [],
      entries: [],
      receipts: [],
      loading: false,
      error: null,
      refetch: () => {},
    });
  }, []);

  const handleRouteSelect = useCallback((route) => {
    if (!route?.id) return;
    const target = document.getElementById(routeCardId(route.id));
    if (!target) return;
    setHighlightedRouteId(route.id);
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });

    window.requestAnimationFrame(() => {
      target?.focus?.({ preventScroll: true });
    });

    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedRouteId(null);
      highlightTimerRef.current = null;
    }, 2200);
  }, []);

  useEffect(() => () => {
    if (highlightTimerRef.current) window.clearTimeout(highlightTimerRef.current);
  }, []);

  if (!isDriverOnly) return <ClientsRoutesBoard />;

  return (
    <div className="driver-clients-routes-view">
      <WeeklyRoutePlanView
        showBackLink={false}
        onRouteSelect={handleRouteSelect}
        onPlanLoad={handlePlanLoad}
      />

      <section className="driver-route-directory" aria-labelledby="driver-route-directory-title">
        <header className="driver-route-directory-header">
          <div className="weekly-plan-kicker">{t('weeklyPlan.allRoutesKicker')}</div>
          <h2 id="driver-route-directory-title">{t('weeklyPlan.allRoutesTitle')}</h2>
          <p>{t('weeklyPlan.allRoutesDescription')}</p>
        </header>
        <ClientsRoutesBoard
          dataOverride={driverDirectory || {
            clients: [],
            routes: [],
            entries: [],
            receipts: [],
            loading: true,
            error: null,
            refetch: () => {},
          }}
          highlightedRouteId={highlightedRouteId}
        />
      </section>
    </div>
  );
}
