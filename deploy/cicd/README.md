# Práctica 16 · Integración y despliegue continuos

`.github/workflows/despliegue.yml` hace, en cada `push` a `main`:

1. `npm test` (las mismas pruebas de `pruebas.yml`).
2. Si pasan: construye la imagen con el `Dockerfile` y la sube a ECR etiquetada con el commit.
3. Registra una revisión nueva de `deploy/ecs/task-definition.json` con esa imagen.
4. Actualiza el servicio `biblioteca-web` y espera a que las tareas nuevas estén sanas en el balanceador.
   Si no lo logran, el paso falla y ECS mantiene las tareas anteriores.

## Preparación (una sola vez)

```powershell
# Proveedor OIDC de GitHub en la cuenta
aws iam create-open-id-connect-provider --url https://token.actions.githubusercontent.com `
  --client-id-list sts.amazonaws.com --profile biblioteca

# Rol que solo puede asumir el ambiente "produccion" del repositorio
aws iam create-role --role-name biblioteca-github-despliegue --assume-role-policy-document file://deploy/cicd/confianza-github.json --profile biblioteca
aws iam put-role-policy --role-name biblioteca-github-despliegue --policy-name despliegue --policy-document file://deploy/cicd/permisos-despliegue.json --profile biblioteca
```

En GitHub (Settings del repositorio):

- **Environments → New environment:** `produccion`. Opcional: exigir aprobación de un integrante antes de desplegar.
- **Variables → Actions:** `AWS_ROLE_ARN` (ARN del rol de arriba) y
  `SECRETO_PRODUCCION_SUFIJO` (los 6 caracteres finales del ARN de `biblioteca/produccion`).

No se guarda ninguna llave de acceso: el rol entrega credenciales que duran una hora.

## Evidencia sugerida

- Un commit pequeño (por ejemplo, subir `version` en `assets/js/config.js`) y la ejecución completa en la
  pestaña Actions, con la duración de cada paso.
- La imagen nueva en ECR con la etiqueta del commit y la revisión nueva de la tarea en ECS.
- Un commit que rompa una prueba: el flujo se detiene en `pruebas` y no despliega.
