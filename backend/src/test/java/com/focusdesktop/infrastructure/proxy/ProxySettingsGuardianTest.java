package com.focusdesktop.infrastructure.proxy;

import static org.junit.jupiter.api.Assertions.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

class ProxySettingsGuardianTest {
    @TempDir Path directory;
    @Test void restoresOwnedSettingsOnEofAndLeaseExpiryWithoutTouchingLiveOsSettings() throws Exception {
        for (boolean eof : List.of(true, false)) {
            Path value = directory.resolve("value"); Files.writeString(value, "original");
            var parent = ProcessHandle.current();
            var process = new ProcessBuilder(parent.info().command().orElseThrow(), "-cp", System.getProperty("java.class.path"),
                    FakeGuardian.class.getName(), directory.resolve("journal.json").toString(), Long.toString(parent.pid()),
                    Long.toString(parent.info().startInstant().orElseThrow().toEpochMilli()), "local-pac", value.toString(), "1500", "5000")
                    .redirectError(ProcessBuilder.Redirect.DISCARD).start();
            var reads = Executors.newSingleThreadExecutor(task -> { var thread = new Thread(task); thread.setDaemon(true); return thread; });
            try {
                var reader = new BufferedReader(new InputStreamReader(process.getInputStream()));
                assertEquals("READY", reads.submit(reader::readLine).get(5, TimeUnit.SECONDS));
                assertEquals("local-pac", Files.readString(value));
                if (eof) process.getOutputStream().close();
                assertTrue(process.waitFor(5, TimeUnit.SECONDS)); assertEquals(0, process.exitValue());
                assertEquals("original", Files.readString(value));
                assertFalse(Files.exists(directory.resolve("journal.json")));
            } finally { process.destroyForcibly(); reads.shutdownNow(); }
        }
    }
    @Test void heartbeatsStayCheapButOwnershipChangesAreCheckedWhenDue() throws Exception {
        var values = new ConcurrentHashMap<String, String>(Map.of("url", "original"));
        var snapshots = new java.util.concurrent.atomic.AtomicInteger();
        var clock = new java.util.concurrent.atomic.AtomicLong();
        var store = new OwnedProxySettings.Store() {
            public long verificationIntervalMillis() { return 5000; }
            public List<OwnedProxySettings.Change> prepare(String pac) {
                return List.of(new OwnedProxySettings.Change("url", read("url"), pac));
            }
            public String read(String key) { return values.get(key); }
            public void write(String key, String value) { values.put(key, value); }
            public Map<String, String> readAll(List<String> keys) {
                snapshots.incrementAndGet();
                return OwnedProxySettings.Store.super.readAll(keys);
            }
        };
        var parent = ProcessHandle.current();
        String[] args = {directory.resolve("paced.json").toString(), Long.toString(parent.pid()),
                Long.toString(parent.info().startInstant().orElseThrow().toEpochMilli()), "local-pac"};
        var executor = Executors.newSingleThreadExecutor();
        var responses = new LinkedBlockingQueue<String>();
        try (var commands = new PipedOutputStream(); var source = new PipedInputStream(commands);
             var output = new PrintStream(new ByteArrayOutputStream()) {
                 @Override public void println(String value) { responses.add(value); }
             }) {
            var guardian = executor.submit(() -> { ProxySettingsGuardian.run(store, args, 15000, source, output, clock::get); return null; });
            try {
                assertEquals("READY", responses.poll(5, TimeUnit.SECONDS));
                assertEquals(1, snapshots.get(), "Apply must confirm settings immediately");
                values.put("url", "user-replacement");
                for (long millis : List.of(0L, 500L, 4999L)) {
                    clock.set(TimeUnit.MILLISECONDS.toNanos(millis));
                    commands.write("PING\n".getBytes()); commands.flush();
                    assertEquals("OK", responses.poll(5, TimeUnit.SECONDS));
                }
                assertEquals(1, snapshots.get(), "Heartbeats must not launch a registry read every tick");
                clock.set(TimeUnit.SECONDS.toNanos(5));
                commands.write("PING\n".getBytes()); commands.flush();
                assertEquals("CHANGED", responses.poll(5, TimeUnit.SECONDS));
                assertEquals("RESTORED", responses.poll(5, TimeUnit.SECONDS));
                guardian.get(5, TimeUnit.SECONDS);
                assertEquals(2, snapshots.get());
                assertEquals("user-replacement", values.get("url"));
            } finally { commands.close(); }
        } finally { executor.shutdownNow(); }
    }
    public static class FakeGuardian {
        public static void main(String[] args) throws Exception {
            Path value = Path.of(args[4]);
            ProxySettingsGuardian.run(new OwnedProxySettings.Store() {
                public long verificationIntervalMillis() { return args.length > 6 ? Long.parseLong(args[6]) : 0; }
                public List<OwnedProxySettings.Change> prepare(String pac) { return List.of(new OwnedProxySettings.Change("url", read("url"), pac)); }
                public String read(String key) { try { return Files.readString(value); } catch (IOException e) { throw new UncheckedIOException(e); } }
                public void write(String key, String next) { try { Files.writeString(value, next); } catch (IOException e) { throw new UncheckedIOException(e); } }
            }, args, args.length > 5 ? Long.parseLong(args[5]) : 1500);
        }
    }
}
