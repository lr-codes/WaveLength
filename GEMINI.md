# Reglas del proyecto Wavelength

## Publicación en GitHub (commit y push)
- Siempre que termines una nueva versión, funcionalidad o conjunto de cambios verificados en el código, **pregunta explícitamente al usuario al final de tu respuesta si quiere que hagas `commit` y `push` a GitHub** para publicarlo en Vercel.
- **No ejecutes `git push` sin confirmación previa del usuario.**
- Cuando el usuario confirme, ejecuta `git add`, `git commit` (con un mensaje descriptivo en español) y `git push` (si falla por `Connection was reset`, reintenta con `git -c http.version=HTTP/1.1 push`).
