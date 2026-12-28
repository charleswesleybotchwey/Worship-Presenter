//! Builds the camera (a DirectShow source, from the softcam project, MIT) with Visual Studio's
//! compiler: for 64-bit programs and for 32-bit ones. It then travels inside the app.
//! Anywhere else, or if the compiler cannot make it, the app is built without the camera and
//! says so; WP_CAMERA_STRICT=1 (GitHub's check) makes that an error instead.
use std::path::{Path, PathBuf};

fn main() {
    println!("cargo:rerun-if-changed=softcam");
    println!("cargo:rerun-if-env-changed=WP_CAMERA_STRICT");
    let out = PathBuf::from(std::env::var("OUT_DIR").unwrap());
    let msvc = std::env::var("CARGO_CFG_TARGET_ENV").as_deref() == Ok("msvc");
    for (target, name) in [("x86_64-pc-windows-msvc", "camera64.dll"), ("i686-pc-windows-msvc", "camera32.dll")] {
        let dll = out.join(name);
        let made = if msvc { build(target, &dll, &out) } else { Err("not on Windows".into()) };
        if let Err(why) = made {
            if msvc && std::env::var("WP_CAMERA_STRICT").as_deref() == Ok("1") {
                panic!("the virtual camera for {target} was not built: {why}");
            }
            if msvc {
                println!("cargo:warning=The virtual camera for {target} was left out: {why}");
            }
            std::fs::write(&dll, b"").unwrap();
        }
    }
}

fn build(target: &str, dll: &Path, out: &Path) -> Result<(), String> {
    let cl = cc::windows_registry::find_tool(target, "cl.exe").ok_or("no Visual C++ compiler for it here")?;
    let src = std::env::current_dir().map_err(|e| e.to_string())?.join("softcam");
    let objects = out.join(format!("camera-{target}"));
    let _ = std::fs::remove_file(dll);
    std::fs::create_dir_all(&objects).map_err(|e| e.to_string())?;
    let mut c = cl.to_command();
    c.current_dir(&objects).args(["/nologo", "/LD", "/MT", "/O2", "/EHsc", "/std:c++17", "/utf-8", "/w", "/MP"]);
    c.args(["/DWIN32", "/D_WINDOWS", "/DNDEBUG", "/DUNICODE", "/D_UNICODE", "/D_CRT_SECURE_NO_WARNINGS"]);
    for dir in ["baseclasses", "", "softcam"] {
        c.arg(format!("/I{}", src.join(dir).display()));
    }
    for dir in ["baseclasses", "softcamcore", "softcam"] {
        let mut files: Vec<_> = std::fs::read_dir(src.join(dir)).map_err(|e| e.to_string())?.flatten().map(|f| f.path()).filter(|p| p.extension().is_some_and(|x| x == "cpp")).collect();
        files.sort();
        c.args(files);
    }
    c.arg(format!("/Fe{}", dll.display())).arg("/link").arg(format!("/DEF:{}", src.join("softcam").join("softcam.def").display()));
    c.args(["strmiids.lib", "winmm.lib", "ole32.lib", "oleaut32.lib", "uuid.lib", "advapi32.lib", "user32.lib", "gdi32.lib"]);
    let done = c.output().map_err(|e| e.to_string())?;
    if done.status.success() && dll.exists() {
        return Ok(());
    }
    let said = String::from_utf8_lossy(&done.stdout);
    let errors: Vec<&str> = said.lines().filter(|l| l.contains("error")).take(12).collect();
    Err(if errors.is_empty() { format!("the compiler stopped ({})", done.status) } else { errors.join(" / ") })
}
