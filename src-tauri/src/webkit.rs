//! WebKitGTK setup on Linux.
//!
//! The compositor always runs. Turning DMA-BUF off instead turns compositing
//! off, and WebKitGTK 2.50 then leaves translucent shadows and old frames on
//! screen (#731); distribution builds also turn it off for NVIDIA unless
//! forced. Painting stays on the CPU and Mesa's software GL unless the user
//! turns GPU acceleration on: on many drivers and virtual GPUs the GPU path
//! freezes windows or leaves them blank. Software frames are handed over in
//! shared memory. GPU frames stay on the GPU, except on NVIDIA's driver: shared
//! memory reads every frame back to the CPU, which caps the frame rate.
//! Every webview also repaints whole frames: WebKitGTK 2.54 composites only
//! the damaged regions of a frame, and the rest of the window stays blank
//! (#650, #705).

#[cfg(any(target_os = "linux", test))]
const COMPOSITING: &str = "WEBKIT_FORCE_DMABUF_RENDERER";
#[cfg(any(target_os = "linux", test))]
const SHARED_MEMORY: &str = "WEBKIT_DMABUF_RENDERER_FORCE_SHM";
#[cfg(any(target_os = "linux", test))]
const SOFTWARE: [&str; 2] = ["WEBKIT_SKIA_ENABLE_CPU_RENDERING", "LIBGL_ALWAYS_SOFTWARE"];

#[cfg(any(target_os = "linux", test))]
fn rendering_env(hardware: bool, nvidia: bool) -> [(&'static str, bool); 5] {
    let shared_memory = !hardware || nvidia;
    [
        ("WEBKIT_DISABLE_DMABUF_RENDERER", false),
        (COMPOSITING, true),
        (SHARED_MEMORY, shared_memory),
        (SOFTWARE[0], !hardware),
        (SOFTWARE[1], !hardware),
    ]
}

/// Applies the `hardwareRendering` preference. The preference decides, over
/// what a previous run of the app may have left in the environment. Must run
/// before any other thread starts.
pub fn prepare() {
    #[cfg(target_os = "linux")]
    {
        let hardware = crate::startup_preference("hardwareRendering")
            .and_then(|value| value.as_bool())
            .unwrap_or(false);
        // SAFETY: called first in `run`, before Tauri starts any thread.
        for (name, on) in rendering_env(hardware, nvidia_driver()) {
            unsafe {
                if on {
                    std::env::set_var(name, "1");
                } else {
                    std::env::remove_var(name);
                }
            }
        }
    }
}

/// WebKit feature that limits compositing to a frame's damaged rectangles.
#[cfg(target_os = "linux")]
const DAMAGE_COMPOSITING: &str = "UseDamagingInformationForCompositing";

/// Webview whose page covers the whole window.
#[cfg(target_os = "linux")]
const MAIN_WEBVIEW: &str = "main";

#[cfg(target_os = "linux")]
pub fn configure_webview<R: tauri::Runtime>(webview: &tauri::Webview<R>) {
    let opaque = webview.label() == MAIN_WEBVIEW;
    let configured = webview.with_webview(move |platform| {
        use webkit2gtk::{glib::object::ObjectType, WebViewExt};
        let view = platform.inner();
        if let Some(settings) = view.settings() {
            // SAFETY: the settings are alive for the call, on the GTK thread
            // that owns them.
            unsafe { features::disable(settings.as_ptr().cast(), DAMAGE_COMPOSITING) };
        }
        // The main page paints every pixel, so a translucent webview only
        // costs: GTK composites each frame with alpha blending instead of an
        // opaque copy. Keeping the GTK window itself transparent avoids
        // filling a theme backdrop before WebKit's frame covers it.
        if opaque {
            view.set_background_color(&gtk::gdk::RGBA::new(0.0, 0.0, 0.0, 1.0));
        }
    });
    if let Err(error) = configured {
        log::warn!("webkit: webview not configured error={error}");
    }
}

/// Whether NVIDIA's proprietary driver is loaded. WebKitGTK's GPU path often
/// freezes the interface on it (#795), so the setting warns before turning on.
pub fn nvidia_driver() -> bool {
    #[cfg(target_os = "linux")]
    {
        std::path::Path::new("/proc/driver/nvidia/version").exists()
    }
    #[cfg(not(target_os = "linux"))]
    false
}

/// What a bug report needs to know about the rendering setup.
pub fn diagnostics() -> serde_json::Value {
    #[cfg(target_os = "linux")]
    {
        let variable = |name| std::env::var(name).ok();
        serde_json::json!({
            "webkitgtk_version": tauri::webview_version().ok(),
            "gpu_acceleration": variable(SOFTWARE[0]).is_none(),
            "nvidia_driver": nvidia_driver(),
            "GDK_BACKEND": variable("GDK_BACKEND"),
            "XDG_SESSION_TYPE": variable("XDG_SESSION_TYPE"),
        })
    }
    #[cfg(not(target_os = "linux"))]
    serde_json::Value::Null
}

/// WebKitGTK's feature API (2.42+), looked up at run time: binding it at link
/// time would keep the app from starting on an older WebKitGTK.
#[cfg(target_os = "linux")]
mod features {
    use std::ffi::{c_char, c_int, c_void, CStr};

    type AllFeatures = unsafe extern "C" fn() -> *mut c_void;
    type ListLength = unsafe extern "C" fn(*mut c_void) -> usize;
    type ListGet = unsafe extern "C" fn(*mut c_void, usize) -> *mut c_void;
    type ListUnref = unsafe extern "C" fn(*mut c_void);
    type Identifier = unsafe extern "C" fn(*mut c_void) -> *const c_char;
    type SetEnabled = unsafe extern "C" fn(*mut c_void, *mut c_void, c_int);

    unsafe fn symbol<T>(name: &CStr) -> Option<T> {
        let address = libc::dlsym(libc::RTLD_DEFAULT, name.as_ptr());
        // SAFETY: the caller names a WebKitGTK function of signature `T`.
        (!address.is_null()).then(|| std::mem::transmute_copy(&address))
    }

    /// Turns `identifier` off in `settings`, when this WebKitGTK has both.
    ///
    /// # Safety
    /// `settings` must point to a live `WebKitSettings`.
    pub unsafe fn disable(settings: *mut c_void, identifier: &str) {
        let (Some(all), Some(length), Some(get), Some(unref), Some(id), Some(set)) = (
            symbol::<AllFeatures>(c"webkit_settings_get_all_features"),
            symbol::<ListLength>(c"webkit_feature_list_get_length"),
            symbol::<ListGet>(c"webkit_feature_list_get"),
            symbol::<ListUnref>(c"webkit_feature_list_unref"),
            symbol::<Identifier>(c"webkit_feature_get_identifier"),
            symbol::<SetEnabled>(c"webkit_settings_set_feature_enabled"),
        ) else {
            return;
        };
        let list = all();
        if list.is_null() {
            return;
        }
        let found = (0..length(list))
            .map(|index| get(list, index))
            .find(|feature| {
                let name = id(*feature);
                !name.is_null() && CStr::from_ptr(name).to_bytes() == identifier.as_bytes()
            });
        if let Some(feature) = found {
            set(settings, feature, 0);
        }
        unref(list);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_gpu_frames_off_shared_memory_except_for_software_or_nvidia() {
        let lookup = |env: &[(&'static str, bool); 5], key: &str| {
            env.iter()
                .find_map(|(name, on)| (*name == key).then_some(*on))
                .unwrap()
        };

        for (hardware, nvidia, expect_shm, expect_software) in [
            (false, false, true, true),
            (false, true, true, true),
            (true, false, false, false),
            (true, true, true, false),
        ] {
            let env = rendering_env(hardware, nvidia);
            assert!(!lookup(&env, "WEBKIT_DISABLE_DMABUF_RENDERER"));
            assert!(lookup(&env, COMPOSITING));
            assert_eq!(lookup(&env, SHARED_MEMORY), expect_shm);
            assert_eq!(lookup(&env, SOFTWARE[0]), expect_software);
            assert_eq!(lookup(&env, SOFTWARE[1]), expect_software);
        }
    }
}
