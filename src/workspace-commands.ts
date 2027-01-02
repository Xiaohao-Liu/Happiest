/** This list deliberately excludes native UI, keychain, phone pairing, host
 * scheduling, raw Very Happy daemon traffic and desktop window management. */
export const workspaceCommands = new Set([
  "machine_store_load", "session_removals", "can_remember_credentials", "local_machine", "ssh_config_aliases", "tailscale_status",
  "connect", "answer_ssh_challenge", "verify_ssh_host", "probe_gateway_machine", "probe_machine", "forget_credential",
  "install_missing_agents", "list_sessions", "machine_status", "machine_agent_usage", "local_session_history",
  "resume_local_session", "resume_exited_session", "create_session", "end_session", "rotation_context", "archive_workspace",
  "tied_exchange", "git_tools", "codex_session_models", "apply_agent_setting", "session_terminal_state", "attach",
  "set_terminal_parked", "open_temporary_terminal", "detach", "terminal_input", "terminal_stage_tied", "terminal_auto_tied",
  "terminal_resize", "terminal_scroll_history", "tied_read_bridges", "remote_directory", "remote_browse_path", "remote_recent",
  "remote_missing_paths", "remote_preview", "remote_read_text", "remote_save_text", "remote_download", "remote_open_external",
  "remote_file_change", "add_session_file", "upload_session_file", "drop_session_files", "room_artifact_action", "room_artifact_preview",
  "list_port_forwards", "start_port_forward", "rename_port_forward", "retry_port_forward", "stop_port_forward",
  "todos_action", "todos_watch", "todos_unwatch", "todos_models", "todos_associate", "overview_brief", "autopilot_check",
  "overleaf_ui", "experiments_action", "workspace_snapshot", "workspace_patch", "workspace_schedule", "workspace_review", "workspace_delivery",
  "workspace_vh", "workspace_vh_list", "workspace_vh_preview", "workspace_forwards",
]);
