mod adjust;
mod cards;
mod color;
mod copy;
mod editor;
mod event;
mod exif;
mod faces;
mod export;
mod fs_ops;
mod imaging;
mod index;
mod jobs;
mod machine;
mod manifest;
mod names;
mod preview;
mod rename_new;
mod retouch;
mod roots;
mod scan;
mod session;
mod shard;
mod web;

use tauri::menu::{Menu, MenuItem, MenuItemKind};
use tauri::{AppHandle, Manager, Wry};

const QUIT_ID: &str = "quit";

/// macOS: Tauri's default menu, but with a Quit (Cmd+Q) that closes the window.
/// The system's own quits at once, without asking about a running copy or
/// unsaved decisions.
fn mac_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let menu = Menu::default(app)?;
    if let Some(MenuItemKind::Submenu(app_menu)) = menu.items()?.into_iter().next() {
        // Quit is the last item of the app's own menu.
        if let Some(MenuItemKind::Predefined(quit)) = app_menu.items()?.pop() {
            app_menu.remove(&quit)?;
            let label = format!("Quit {}", app.package_info().name);
            app_menu.append(&MenuItem::with_id(app, QUIT_ID, label, true, Some("Cmd+Q"))?)?;
        }
    }
    Ok(menu)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Never keep a user folder as the process working directory. On Windows a
    // directory that is any process's CWD cannot be renamed or moved until that
    // process exits — which would silently lock the destination folder while the
    // app runs. Anchor to a neutral temp dir up front.
    let _ = std::env::set_current_dir(std::env::temp_dir());

    let mut builder = tauri::Builder::default();
    if cfg!(target_os = "macos") {
        builder = builder.menu(mac_menu).on_menu_event(|app, event| {
            if event.id() == QUIT_ID {
                match app.get_webview_window("main") {
                    Some(window) => drop(window.close()),
                    None => app.exit(0),
                }
            }
        });
    }
    builder
        // Two copies of the app on one computer would write the same session
        // and manifest files; a second launch just brings the first forward.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        // The window shows the app only: a link never takes it to a website.
        .plugin(
            tauri::plugin::Builder::<tauri::Wry, ()>::new("stay-in-app")
                .on_navigation(|_, url| {
                    matches!(url.scheme(), "tauri" | "asset" | "about")
                        || matches!(url.host_str(), Some("localhost" | "tauri.localhost" | "127.0.0.1"))
                })
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(jobs::Jobs::default())
        .manage(roots::Roots::default())
        .manage(session::Sessions::default())
        .manage(event::Events::default())
        .setup(|app| {
            machine::init(app.handle());
            preview::init(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            fs_ops::check_dir,
            fs_ops::open_dest_folder,
            fs_ops::save_csv,
            fs_ops::copy_text,
            editor::editor_program,
            editor::editor_pick,
            editor::editor_reset,
            editor::open_in_editor,
            faces::detect_faces,
            cards::find_cards,
            scan::scan_source,
            manifest::renamed_targets,
            index::index_media,
            preview::get_previews,
            preview::warm_previews,
            preview::cache_size,
            preview::clear_cache,
            copy::copy_media,
            session::session_open,
            session::session_put,
            event::event_open,
            event::event_put,
            export::archive_meta,
            export::export_categories,
            jobs::cancel_job
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
