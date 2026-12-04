//! The interface size (E58.7, ADR 0029): the webview's own zoom.
//!
//! Every webview of the app is zoomed to `InterfaceSize::factor()` of the
//! settings: once the windows exist, before the main window is shown (so the
//! first paint is at the right size), after each page load, and at once on
//! `Event::InterfaceSizeChanged`. The zoom keeps the window's size and
//! position; only what the webview draws grows. The surfaces that show a font
//! take the zoom back in CSS (`fm-true-size`, DESIGN.md).

use std::collections::HashMap;
use std::sync::Mutex;

use fm_api::event::Event;
use tauri::webview::PageLoadPayload;
use tauri::{AppHandle, Manager, Runtime, Webview};

/// The zoom factor every webview of the app has now, and the zoom each
/// webview was last given (by its label), so a test can see the zoom reach
/// every window.
#[derive(Debug)]
pub struct InterfaceZoom {
    factor: Mutex<f64>,
    applied: Mutex<HashMap<String, f64>>,
}

impl InterfaceZoom {
    /// The zoom at start: the factor of the size in the settings.
    pub fn new(factor: f64) -> Self {
        Self {
            factor: Mutex::new(factor),
            applied: Mutex::new(HashMap::new()),
        }
    }

    /// The factor applied now.
    pub fn factor(&self) -> f64 {
        *self.factor.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The zoom the webview `label` was last given; `None` before its first.
    pub fn applied(&self, label: &str) -> Option<f64> {
        self.applied
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .get(label)
            .copied()
    }

    fn set(&self, factor: f64) {
        *self.factor.lock().unwrap_or_else(|e| e.into_inner()) = factor;
    }

    fn record(&self, label: &str, factor: f64) {
        self.applied
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(label.to_owned(), factor);
    }
}

/// Registers the page-load hook that keeps every webview at the zoom
/// [`manage`] registers.
pub fn wire<R: Runtime>(builder: tauri::Builder<R>) -> tauri::Builder<R> {
    builder.on_page_load(on_page_load)
}

/// Registers the zoom at start, before any window is made.
pub fn manage<R: Runtime>(app: &AppHandle<R>, factor: f64) {
    app.manage(InterfaceZoom::new(factor));
}

/// Zooms every webview of the app to the factor applied now (the setup
/// hook, before the main window is shown).
pub fn apply_current<R: Runtime>(app: &AppHandle<R>) {
    let zoom = app.state::<InterfaceZoom>();
    let factor = zoom.factor();
    for (label, window) in app.webview_windows() {
        match window.set_zoom(factor) {
            Ok(()) => zoom.record(&label, factor),
            Err(e) => warn(&e, factor, &label),
        }
    }
}

/// Applies a new interface size at once, in every webview.
pub fn on_app_event<R: Runtime>(app: &AppHandle<R>, event: &Event) {
    if let Event::InterfaceSizeChanged { interface_size } = event {
        app.state::<InterfaceZoom>().set(interface_size.factor);
        apply_current(app);
    }
}

/// A page that starts or finishes loading (a reload, the help window's next
/// page) gets the zoom again: as it starts, and once it has loaded, in case
/// the engine reset it on the navigation.
fn on_page_load<R: Runtime>(webview: &Webview<R>, _: &PageLoadPayload<'_>) {
    let zoom = webview.app_handle().state::<InterfaceZoom>();
    let factor = zoom.factor();
    match webview.set_zoom(factor) {
        Ok(()) => zoom.record(webview.label(), factor),
        Err(e) => warn(&e, factor, webview.label()),
    }
}

fn warn(e: &tauri::Error, factor: f64, label: &str) {
    tracing::warn!(error = %e, factor, webview = label, "the interface size was not applied");
}
