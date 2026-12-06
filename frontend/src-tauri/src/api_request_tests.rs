use super::*;
use std::future::Future;
use std::io::{BufRead, BufReader};
use std::sync::mpsc;
use std::task::{Context, Poll, Wake, Waker};

fn read_request(stream: &std::net::TcpStream, expected: &str) {
    stream
        .set_read_timeout(Some(Duration::from_secs(5)))
        .unwrap();
    let mut reader = BufReader::new(stream.try_clone().unwrap());
    let mut line = String::new();
    reader.read_line(&mut line).unwrap();
    assert!(line.starts_with(expected));
    let mut headers = String::new();
    loop {
        line.clear();
        reader.read_line(&mut line).unwrap();
        if line == "\r\n" {
            break;
        }
        assert!(!line.is_empty());
        headers.push_str(&line.to_lowercase());
    }
    assert!(headers.contains("authorization: bearer fixture-token"));
    assert!(headers.contains("origin: tauri://localhost"));
}

fn accept_request(listener: &TcpListener) -> std::net::TcpStream {
    let deadline = Instant::now() + Duration::from_secs(10);
    loop {
        match listener.accept() {
            Ok((stream, _)) => {
                // Windows accepted sockets can inherit the nonblocking listener mode.
                stream.set_nonblocking(false).unwrap();
                return stream;
            }
            Err(error) if error.kind() == io::ErrorKind::WouldBlock => {
                assert!(
                    Instant::now() < deadline,
                    "Timed out waiting for the fixture request"
                );
                thread::sleep(Duration::from_millis(5));
            }
            Err(error) => panic!("Fixture accept failed: {error}"),
        }
    }
}

#[test]
fn slow_website_setup_yields_and_keeps_other_api_requests_responsive() {
    let directory = env::temp_dir().join(format!(
        "focusdesktop-api-test-{}-{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    fs::create_dir_all(&directory).unwrap();
    fs::write(directory.join("api-token"), "fixture-token").unwrap();
    let supervisor = Arc::new(BackendSupervisor {
        status: Mutex::new(BackendStatus::new("ready", "fixture", None)),
        child: Mutex::new(None),
        worker: Mutex::new(None),
        stop: AtomicBool::new(false),
        data_dir: directory.clone(),
        log_path: directory.join("backend.log"),
    });
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.set_nonblocking(true).unwrap();
    let base = format!("http://127.0.0.1:{}", listener.local_addr().unwrap().port());
    let (entered_tx, entered_rx) = mpsc::channel();
    let (release_tx, release_rx) = mpsc::channel();
    let server = thread::spawn(move || {
        let mut setup = accept_request(&listener);
        read_request(&setup, "PATCH /api/v1/website-protection ");
        let delayed = thread::spawn(move || {
            entered_tx.send(()).unwrap();
            let _ = release_rx.recv_timeout(Duration::from_secs(10));
            write!(setup, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 17\r\nConnection: close\r\n\r\n{{\"state\":\"READY\"}}").unwrap();
        });
        let mut other = accept_request(&listener);
        read_request(&other, "GET /api/v1/sessions/active ");
        write!(
            other,
            "HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n"
        )
        .unwrap();
        delayed.join().unwrap();
    });
    let mut setup = Box::pin(request_from_worker(
        "PATCH".to_owned(),
        "/api/v1/website-protection".to_owned(),
        None,
        supervisor.clone(),
        base.clone(),
    ));
    struct NoopWake;
    impl Wake for NoopWake {
        fn wake(self: Arc<Self>) {}
    }
    let waker = Waker::from(Arc::new(NoopWake));
    let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        // Polling the command must yield before the deliberately delayed response.
        assert!(matches!(
            setup.as_mut().poll(&mut Context::from_waker(&waker)),
            Poll::Pending
        ));
        entered_rx.recv_timeout(Duration::from_secs(5)).unwrap();
        let response = tauri::async_runtime::block_on(request_from_worker(
            "GET".to_owned(),
            "/api/v1/sessions/active".to_owned(),
            None,
            supervisor,
            base,
        ))
        .unwrap();
        assert_eq!(response.status, 204);
        assert!(response.body.is_none());
    }));
    let _ = release_tx.send(());
    let response = tauri::async_runtime::block_on(setup).unwrap();
    server.join().unwrap();
    fs::remove_dir_all(directory).unwrap();
    result.unwrap();
    assert_eq!(response.status, 200);
    assert_eq!(response.body.unwrap()["state"], "READY");
}
