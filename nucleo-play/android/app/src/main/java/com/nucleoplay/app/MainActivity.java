package com.nucleoplay.app;

import android.os.Bundle;
import android.webkit.WebSettings;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        aplicarTamanoDeLetra();
    }

    @Override
    public void onResume() {
        super.onResume();
        aplicarTamanoDeLetra();
    }

    /** Respeta el tamaño de letra elegido en Ajustes > Accesibilidad del teléfono. */
    private void aplicarTamanoDeLetra() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        float escala = getResources().getConfiguration().fontScale;
        WebSettings ajustes = getBridge().getWebView().getSettings();
        ajustes.setTextZoom(Math.round(escala * 100));
    }
}
