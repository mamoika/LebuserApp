import { supabase } from './supabaseClient';
import { throwRpcError } from './rpcError';

export async function callAdminRpc(sessionToken, fn, args = {}) {
  const { data, error } = await supabase.rpc(fn, {
    p_session_token: sessionToken,
    ...args,
  });
  if (error) throwRpcError(error, `${fn} failed`);
  if (data?.error) throw new Error(data.error);
  return data;
}

export function getAdminDatabaseStatus(sessionToken) {
  return callAdminRpc(sessionToken, 'admin_get_database_status');
}

export function upsertAppSetting(sessionToken, key, value) {
  return callAdminRpc(sessionToken, 'admin_upsert_app_setting', {
    p_key: key,
    p_value: value,
  });
}

export function saveLaundryTrolleyCount(sessionToken, count) {
  return upsertAppSetting(sessionToken, 'laundry_trolley_count', count);
}

export function upsertCostSettings(sessionToken, settings) {
  return callAdminRpc(sessionToken, 'admin_upsert_cost_settings', {
    p_settings: settings,
  });
}

export function upsertDailyCosts(sessionToken, rows) {
  return callAdminRpc(sessionToken, 'admin_upsert_daily_costs', {
    p_rows: rows,
  });
}

export function upsertCostsPerformanceProgi(sessionToken, monthKey, value) {
  return callAdminRpc(sessionToken, 'save_costs_performance_progi', {
    p_month_key: monthKey,
    p_value: value,
  });
}

export function paintTimelineShift(sessionToken, employeeId, date, scheduleValue, hours, role) {
  return callAdminRpc(sessionToken, 'admin_paint_timeline_shift', {
    p_employee_id: employeeId,
    p_entry_date: date,
    p_schedule_value: scheduleValue,
    p_hours: hours,
    p_role: role,
  });
}

export function pruneUserSessions(sessionToken, keepActive = 10) {
  return callAdminRpc(sessionToken, 'admin_prune_user_sessions', {
    p_keep_active: keepActive,
  });
}

export function revokeUserSession(sessionToken, sessionId) {
  return callAdminRpc(sessionToken, 'admin_revoke_user_session', {
    p_user_session_id: sessionId,
  });
}

export function getAdminKioskDevices(sessionToken) {
  return callAdminRpc(sessionToken, 'admin_get_kiosk_devices');
}

export function renameAdminKioskDevice(sessionToken, deviceId, name) {
  return callAdminRpc(sessionToken, 'admin_rename_kiosk_device', {
    p_device_id: deviceId,
    p_name: name,
  });
}

export function revokeAdminKioskDevice(sessionToken, deviceId) {
  return callAdminRpc(sessionToken, 'admin_revoke_kiosk_device', {
    p_device_id: deviceId,
  });
}

export function linkUserEmployee(sessionToken, userId, employeeId) {
  return callAdminRpc(sessionToken, 'admin_link_user_employee', {
    p_user_id: userId,
    p_employee_id: employeeId || null,
  });
}

export function updateAdminUserProfile(sessionToken, userId, name, role, routes, employeeId, car) {
  return callAdminRpc(sessionToken, 'admin_update_user_profile', {
    p_user_id: userId,
    p_name: name,
    p_role: role,
    p_routes: routes,
    p_employee_id: employeeId || null,
    p_car: car || null,
  });
}

export function getAdminUserModulePermissions(sessionToken) {
  return callAdminRpc(sessionToken, 'admin_get_user_module_permissions');
}

export function saveAdminUserModulePermissions(sessionToken, userId, moduleAccess) {
  return callAdminRpc(sessionToken, 'admin_save_user_module_permissions', {
    p_user_id: userId,
    p_module_access: moduleAccess,
  });
}

export function approveWorkTime(sessionToken, reportId, workStart, workEnd) {
  return callAdminRpc(sessionToken, 'admin_approve_work_time', {
    p_report_id: reportId,
    p_work_start: workStart,
    p_work_end: workEnd,
  });
}

export function rejectWorkTime(sessionToken, reportId, note) {
  return callAdminRpc(sessionToken, 'admin_reject_work_time', {
    p_report_id: reportId,
    p_note: note || null,
  });
}

export function saveDriverCardSettings(sessionToken, employeeId, required, lastDownloadedOn, year, month) {
  return callAdminRpc(sessionToken, 'admin_save_driver_card_settings_for_month', {
    p_employee_id: employeeId,
    p_required: Boolean(required),
    p_last_downloaded_on: lastDownloadedOn || null,
    p_year: year,
    p_month: month,
  });
}

export function markDriverCardDownloaded(sessionToken, employeeId, downloadedOn) {
  return callAdminRpc(sessionToken, 'mark_driver_card_downloaded', {
    p_employee_id: employeeId,
    p_downloaded_on: downloadedOn || null,
  });
}

export function revokeDriverCardDownload(sessionToken, eventId) {
  return callAdminRpc(sessionToken, 'revoke_driver_card_download', { p_event_id: eventId });
}

export function archiveAdminUser(sessionToken, userId, archive = true) {
  return callAdminRpc(sessionToken, 'admin_archive_user', {
    p_user_id: userId,
    p_archive: Boolean(archive),
  });
}
