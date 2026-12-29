# Directorio de reclutados: permisos de Firestore

Ruta nueva: `clientes/{clienteId}/campanas/{campanaId}/reclutados/{registroId}`.
No se cuenta como voto confirmado ni se agregan sus registros a métricas de la red.
Se requiere consentimiento para el registro. El titular consulta los registros de su campaña; cada líder consulta exclusivamente los que registró.

No se incluye un archivo firestore.rules completo porque el repositorio no contiene las reglas de producción. Integra el bloque siguiente en `match /databases/{database}/documents` de las reglas existentes, después de revisar cualquier regla comodín que también coincida (los permisos coincidentes se combinan con OR). No reemplaces las reglas existentes por este ejemplo. Prueba con usuarios de dos clientes, dos líderes, un titular y una sesión anónima antes de publicar. Verifica también las reglas de las escrituras ya existentes de nodos, usuarios y métricas en la conversión.

```
match /clientes/{clienteId}/campanas/{campanaId}/reclutados/{registroId} {
  function perfil() {
    return get(/databases/$(database)/documents/usuarios/$(request.auth.uid)).data;
  }
  function miembro() {
    return request.auth != null
      && request.auth.token.email_verified == true
      && perfil().estado == 'activo'
      && perfil().clienteId == clienteId
      && (perfil().rol == 'cliente_admin'
          || (perfil().rol == 'red_usuario' && perfil().campanaId == campanaId))
      && exists(/databases/$(database)/documents/clientes/$(clienteId)/campanas/$(campanaId));
  }
  function titular() { return perfil().rol == 'cliente_admin'; }
  function puedeGestionar() {
    return miembro() && (titular() || resource.data.creadoPor == request.auth.uid);
  }
  function etiquetaValida(id) {
    let path = /databases/$(database)/documents/clientes/$(clienteId)/etiquetasNodo/$(id);
    return id.matches('^[A-Za-z0-9_-]{1,150}
    let d = request.resource.data;
    return d.keys().hasAll(['nombre','apellido','email','telefono','etiquetaId','consentimiento','creadoPor','creadoEn','actualizadoEn'])
      && d.keys().hasOnly(['nombre','apellido','email','telefono','etiquetaId','consentimiento','creadoPor','creadoEn','actualizadoEn'])
      && d.nombre is string && d.nombre.size() > 0 && d.nombre.size() <= 100
      && d.apellido is string && d.apellido.size() > 0 && d.apellido.size() <= 100
      && d.email is string && d.email.size() > 3 && d.email.size() <= 254
      && d.telefono is string && d.telefono.size() >= 8 && d.telefono.size() <= 30
      && d.etiquetaId is string && d.etiquetaId.size() > 0
      && etiquetaValida(d.etiquetaId)
      && d.consentimiento == true
      && d.creadoPor is string && d.creadoEn is timestamp
      && d.actualizadoEn == request.time;
  }
  allow get, list: if puedeGestionar();
  allow create: if miembro() && datosValidos()
      && request.resource.data.creadoPor == request.auth.uid
      && request.resource.data.creadoEn == request.time;
  allow update: if puedeGestionar() && datosValidos()
      && request.resource.data.creadoPor == resource.data.creadoPor
      && request.resource.data.creadoEn == resource.data.creadoEn;
  allow delete: if puedeGestionar();
}
```

Conversión: la app abre el formulario de Mi red con los datos originales y conserva los límites y permisos del plan. El documento del directorio se elimina en la misma transacción de Firestore que crea el nodo y el perfil de acceso. La cuenta de Firebase Auth se crea antes de la transacción, conforme al flujo existente: si Firestore falla, revisa si quedó una cuenta Auth sin perfil antes de reintentar. WhatsApp se abre después de que la transacción se haya guardado.
)
      && ((exists(path) && get(path).data.get('eliminada', false) != true)
          || (!exists(path) && id.matches('^predeterminada-([0-9]|1[0-5])
    let d = request.resource.data;
    return d.keys().hasAll(['nombre','apellido','email','telefono','etiquetaId','consentimiento','creadoPor','creadoEn','actualizadoEn'])
      && d.keys().hasOnly(['nombre','apellido','email','telefono','etiquetaId','consentimiento','creadoPor','creadoEn','actualizadoEn'])
      && d.nombre is string && d.nombre.size() > 0 && d.nombre.size() <= 100
      && d.apellido is string && d.apellido.size() > 0 && d.apellido.size() <= 100
      && d.email is string && d.email.size() > 3 && d.email.size() <= 254
      && d.telefono is string && d.telefono.size() >= 8 && d.telefono.size() <= 30
      && d.etiquetaId is string && d.etiquetaId.size() > 0
      && etiquetaValida(d.etiquetaId)
      && d.consentimiento == true
      && d.creadoPor is string && d.creadoEn is timestamp
      && d.actualizadoEn == request.time;
  }
  allow get, list: if puedeGestionar();
  allow create: if miembro() && datosValidos()
      && request.resource.data.creadoPor == request.auth.uid
      && request.resource.data.creadoEn == request.time;
  allow update: if puedeGestionar() && datosValidos()
      && request.resource.data.creadoPor == resource.data.creadoPor
      && request.resource.data.creadoEn == resource.data.creadoEn;
  allow delete: if puedeGestionar();
}
```

Conversión: la app abre el formulario de Mi red con los datos originales y conserva los límites y permisos del plan. El documento del directorio se elimina en la misma transacción de Firestore que crea el nodo y el perfil de acceso. La cuenta de Firebase Auth se crea antes de la transacción, conforme al flujo existente: si Firestore falla, revisa si quedó una cuenta Auth sin perfil antes de reintentar. WhatsApp se abre después de que la transacción se haya guardado.
)));
  }
  function datosValidos() {
    let d = request.resource.data;
    return d.keys().hasAll(['nombre','apellido','email','telefono','etiquetaId','consentimiento','creadoPor','creadoEn','actualizadoEn'])
      && d.keys().hasOnly(['nombre','apellido','email','telefono','etiquetaId','consentimiento','creadoPor','creadoEn','actualizadoEn'])
      && d.nombre is string && d.nombre.size() > 0 && d.nombre.size() <= 100
      && d.apellido is string && d.apellido.size() > 0 && d.apellido.size() <= 100
      && d.email is string && d.email.size() > 3 && d.email.size() <= 254
      && d.telefono is string && d.telefono.size() >= 8 && d.telefono.size() <= 30
      && d.etiquetaId is string && d.etiquetaId.size() > 0
      && etiquetaValida(d.etiquetaId)
      && d.consentimiento == true
      && d.creadoPor is string && d.creadoEn is timestamp
      && d.actualizadoEn == request.time;
  }
  allow get, list: if puedeGestionar();
  allow create: if miembro() && datosValidos()
      && request.resource.data.creadoPor == request.auth.uid
      && request.resource.data.creadoEn == request.time;
  allow update: if puedeGestionar() && datosValidos()
      && request.resource.data.creadoPor == resource.data.creadoPor
      && request.resource.data.creadoEn == resource.data.creadoEn;
  allow delete: if puedeGestionar();
}
```

Conversión: la app abre el formulario de Mi red con los datos originales y conserva los límites y permisos del plan. El documento del directorio se elimina en la misma transacción de Firestore que crea el nodo y el perfil de acceso. La cuenta de Firebase Auth se crea antes de la transacción, conforme al flujo existente: si Firestore falla, revisa si quedó una cuenta Auth sin perfil antes de reintentar. WhatsApp se abre después de que la transacción se haya guardado.
