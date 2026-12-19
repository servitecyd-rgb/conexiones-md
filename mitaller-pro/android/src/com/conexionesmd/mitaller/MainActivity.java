package com.conexionesmd.mitaller;

import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

public class MainActivity extends Activity {
    // No cambiar nunca: los datos guardados quedan ligados a esta dirección interna.
    private static final String HOST = "mitaller.conexionesmd.app";
    private static final int PICK = 1;
    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private Uri photo;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        web.setBackgroundColor(0xff0a0e14);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setTextZoom(100);
        web.addJavascriptInterface(new Bridge(), "Android");

        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (!HOST.equals(u.getHost())) return null;
                String path = u.getPath() == null || u.getPath().equals("/") ? "index.html" : u.getPath().substring(1);
                String type = path.endsWith(".html") ? "text/html" : path.endsWith(".js") ? "text/javascript"
                        : path.endsWith(".css") ? "text/css" : path.endsWith(".woff2") ? "font/woff2"
                        : path.endsWith(".png") ? "image/png" : "application/octet-stream";
                try {
                    return new WebResourceResponse(type, "UTF-8", getAssets().open(path));
                } catch (Exception e) {
                    return new WebResourceResponse("text/plain", "UTF-8", new ByteArrayInputStream(new byte[0]));
                }
            }
            // Sin @Override: la firma existe desde Android 7 y compilamos contra una API anterior.
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (HOST.equals(r.getUrl().getHost())) return false;
                String scheme = r.getUrl().getScheme();
                if ("https".equals(scheme) || "tel".equals(scheme)) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); }
                    catch (Exception e) { message("No hay una app para abrir ese enlace"); }
                }
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = cb;
                photo = null;
                String[] accept = p.getAcceptTypes();
                boolean image = accept.length > 0 && accept[0].startsWith("image/");
                Intent pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType(image ? "image/*" : "*/*");
                Intent open = Intent.createChooser(pick, image ? "Foto del equipo" : "Elegir respaldo");
                if (image) {
                    String name = "foto-" + System.currentTimeMillis() + ".jpg";
                    photo = Files.uri(name);
                    Intent cam = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, photo);
                    cam.setClipData(ClipData.newRawUri("", photo));
                    cam.addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    open.putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[] { cam });
                }
                try { startActivityForResult(open, PICK); }
                catch (Exception e) { chooser = null; cb.onReceiveValue(null); }
                return true;
            }
        });

        setContentView(web);
        web.loadUrl("https://" + HOST + "/index.html");
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        if (code != PICK || chooser == null) return;
        Uri chosen = null;
        if (result == RESULT_OK) {
            if (data != null && data.getData() != null) chosen = data.getData();
            else if (photo != null && new File(Files.dir(this), photo.getLastPathSegment()).length() > 0) chosen = photo;
        }
        chooser.onReceiveValue(chosen == null ? null : new Uri[] { chosen });
        chooser = null;
    }

    /** El botón "atrás" del teléfono cierra la ventana abierta o vuelve a la pantalla anterior. */
    @Override public void onBackPressed() {
        web.evaluateJavascript("window.appBack ? window.appBack() : false", new ValueCallback<String>() {
            @Override public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }

    private void message(final String text) {
        runOnUiThread(new Runnable() {
            @Override public void run() { Toast.makeText(MainActivity.this, text, Toast.LENGTH_LONG).show(); }
        });
    }

    private class Bridge {
        @JavascriptInterface public boolean share(String name, String mime, String base64) {
            try {
                String safe = name.replaceAll("[^A-Za-z0-9._-]", "_");
                File f = new File(Files.dir(MainActivity.this), safe);
                FileOutputStream out = new FileOutputStream(f);
                out.write(Base64.decode(base64, Base64.DEFAULT));
                out.close();
                Uri u = Files.uri(safe);
                Intent send = new Intent(Intent.ACTION_SEND).setType(mime).putExtra(Intent.EXTRA_STREAM, u);
                send.setClipData(ClipData.newRawUri("", u));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                startActivity(Intent.createChooser(send, "Guardar o enviar"));
                return true;
            } catch (Exception e) {
                message("No se pudo compartir el archivo");
                return false;
            }
        }

        /** Consulta la tasa; solo permite el servicio de tasas. */
        @JavascriptInterface public void get(final String url, final String id) {
            if (!url.startsWith("https://ve.dolarapi.com/v1/") || !id.matches("[a-z0-9]+")) return;
            new Thread(new Runnable() {
                @Override public void run() {
                    String body = "";
                    try {
                        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                        c.setConnectTimeout(8000);
                        c.setReadTimeout(8000);
                        if (c.getResponseCode() == 200) {
                            InputStream in = c.getInputStream();
                            ByteArrayOutputStream all = new ByteArrayOutputStream();
                            byte[] buf = new byte[4096];
                            for (int n; (n = in.read(buf)) > 0; ) all.write(buf, 0, n);
                            in.close();
                            body = all.toString("UTF-8");
                        }
                    } catch (Exception e) { body = ""; }
                    final String js = "window.netReply('" + id + "'," + JSONObject.quote(body) + ")";
                    web.post(new Runnable() {
                        @Override public void run() { web.evaluateJavascript(js, null); }
                    });
                }
            }).start();
        }
    }
}
