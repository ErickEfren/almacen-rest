# Almacén distribuido REST

El inventario de una tienda repartido entre tres servidores que se comunican por HTTP. Cada servidor es dueño de un producto. Un cliente puede pedir cualquier producto entrando por cualquiera de ellos: si el producto no es de ese servidor, el servidor reenvía el pedido a su dueño y devuelve la respuesta.

| Nodo | Nombre | Producto | Puerto local |
|---|---|---|---|
| N1 | Almacén Norte | Manzanas | 7001 |
| N2 | Almacén Centro | Peras | 7002 |
| N3 | Almacén Sur | Bananas | 7003 |

```mermaid
flowchart LR
  navegador[Página web] --> web[Servidor web :8080]
  web --> N1[N1 Manzanas]
  web --> N2[N2 Peras]
  web --> N3[N3 Bananas]
  N1 <--> N2
  N2 <--> N3
  N1 <--> N3
```

La página web habla con los nodos reales a través del servidor web, que solo reenvía las peticiones. Desde la página puedes:

- Elegir por qué nodo entra el pedido.
- Ver las existencias de cada nodo.
- Buscar un pedido preguntándole a cualquier nodo.
- Apagar y encender nodos para ver qué pasa cuando uno se cae.

## Cómo correrlo

Requisito: Node.js 18 o más reciente. No hay dependencias externas.

```bash
npm start
```

Levanta los tres nodos y el servidor web. Abre **http://127.0.0.1:8080**. En PowerShell, si aparece el error de "ejecución de scripts deshabilitada", usa `npm.cmd start`.

También se puede levantar cada parte en su propia terminal:

```bash
npm run nodo:N1
npm run nodo:N2
npm run nodo:N3
npm run web
npm run cliente -- N1 Ana
```

El cliente de consola acepta `order Peras 2`, `pedido N2-1`, `stock` y `salir`.

### Con Docker

```bash
docker build -t almacen-rest .
docker run -p 8080:8080 almacen-rest
```

Para correr cada nodo en su propio contenedor, como si fueran servidores distintos:

```bash
docker compose up --build
```

Las direcciones de los nodos se cambian con `N1_URL`, `N2_URL` y `N3_URL`, el puerto con `PORT` y la interfaz con `HOST`.

## Cómo funciona un pedido

1. El cliente manda `POST /pedidos` a cualquier nodo con una cabecera `Idempotency-Key`.
2. Si el producto es de ese nodo, lo descuenta dentro de una sección crítica protegida con un semáforo.
3. Si no es suyo, reenvía el pedido a su dueño con la cabecera `x-enrutado-por`. El dueño lo atiende y la respuesta regresa por el mismo camino.
4. Si el dueño no responde, el nodo de entrada contesta `502` o `504`. El cliente reintenta con la misma clave, y así un reintento nunca descuenta dos veces.

| Código | Significado |
|---|---|
| 201 | Pedido despachado |
| 409 | Sin existencias suficientes |
| 421 | Un pedido reenviado llegó a un nodo que no es el dueño |
| 502 / 504 | El nodo dueño no está disponible o no respondió a tiempo |

## API

Cada nodo expone las siguientes rutas. A través del servidor web se llaman como `/api/nodos/{N1|N2|N3}/...`.

| Método y ruta | Qué hace |
|---|---|
| `GET /salud` | Estado del nodo |
| `GET /inventario` | Existencias locales del nodo |
| `GET /stock` | Existencias de los tres nodos, consultadas desde este |
| `POST /pedidos` | Crea un pedido: `{"producto":"Peras","cantidad":2,"cliente":"Ana"}` |
| `GET /pedidos/{id}` | Busca un pedido; si es de otro nodo, le pregunta a su dueño |

```bash
curl -X POST http://127.0.0.1:8080/api/nodos/N1/pedidos -H "Content-Type: application/json" -H "Idempotency-Key: prueba-1" -d "{\"producto\":\"Peras\",\"cantidad\":2,\"cliente\":\"Ana\"}"
```

## Estructura

| Ruta | Contenido |
|---|---|
| `iniciar.js` | Levanta los tres nodos y el servidor web con un solo comando |
| `rest/servicio.js` | Lógica de cada nodo: rutas, reenvío e idempotencia |
| `rest/nodo.js` | Servidor HTTP de un nodo |
| `rest/config.js` | Nodos, productos y direcciones |
| `rest/cliente.js` | Cliente de consola |
| `web/servidor.js` | Sirve la página y reenvía `/api/nodos/...` al nodo indicado |
| `web/public/` | La página web |
| `src/` | Semáforo e inventario |

## Despliegue en la nube

La app lee el puerto de la variable `PORT` y escucha en `0.0.0.0`, que es lo que piden las tres nubes. Todo se guarda en memoria, así que en cada nube debe correr **una sola instancia**. Si hubiera dos, cada una tendría su propio inventario.

### Google Cloud: Cloud Run

En la consola de Google Cloud abre Cloud Shell (el icono `>_` de arriba) y corre:

```bash
git clone https://github.com/ErickEfren/almacen-rest
cd almacen-rest
gcloud run deploy almacen-rest --source . --region us-central1 --allow-unauthenticated --max-instances 1
```

Si pregunta si habilita APIs o crea el repositorio de Artifact Registry, responde `y`. Cloud Run construye la imagen con el `Dockerfile` y al final imprime la dirección `https://almacen-rest-....run.app`.

### Azure: App Service

En el portal de Azure abre Cloud Shell (Bash) y corre:

```bash
git clone https://github.com/ErickEfren/almacen-rest
cd almacen-rest
az webapp up --name almacen-rest-rbee --runtime "NODE:24-lts" --sku F1 --location centralus
```

App Service ejecuta `npm start`, le pasa el puerto en `PORT` y publica la app en `https://almacen-rest-rbee.azurewebsites.net`. El nombre tiene que ser único en todo Azure: si ya existe, cámbiale el sufijo. El plan F1 es gratuito y corre una sola instancia.

También se puede hacer desde el portal: **Crear un recurso → Aplicación web**, con Publicar: Código, Pila: Node 24 LTS, Sistema operativo: Linux y Plan: Gratis F1. Luego, en **Centro de implementación**, conectas GitHub y eliges este repositorio y la rama `main`.

### AWS

App Runner ya no acepta cuentas nuevas desde el 30 de abril de 2026. Quedan estas dos opciones.

**Opción A: ECS Express Mode (con HTTPS).** En la consola de AWS abre CloudShell y sube la imagen a ECR:

```bash
git clone https://github.com/ErickEfren/almacen-rest
cd almacen-rest
REGION=us-east-1
CUENTA=$(aws sts get-caller-identity --query Account --output text)
IMAGEN=$CUENTA.dkr.ecr.$REGION.amazonaws.com/almacen-rest:latest
aws ecr create-repository --repository-name almacen-rest --region $REGION
aws ecr get-login-password --region $REGION | docker login --username AWS --password-stdin $CUENTA.dkr.ecr.$REGION.amazonaws.com
docker build -t $IMAGEN .
docker push $IMAGEN
echo $IMAGEN
```

Después ve a **Amazon ECS → Express mode → Create** y configura así:

- **Image URI:** la que imprimió el último comando.
- **Roles:** deja que la consola cree el *task execution role* y el *infrastructure role*.
- **Container port:** `8080`.
- **Health check path:** `/salud`.
- **Tareas:** mínimo 1 y máximo 1.

Al terminar, la consola muestra una dirección `https://....ecs.us-east-1.on.aws/`. El balanceador y Fargate cobran por hora, así que borra el servicio cuando ya no lo uses.

**Opción B: Elastic Beanstalk (sin Docker).** Crea un ZIP del proyecto con `git archive -o app.zip HEAD`. En **Elastic Beanstalk → Create application**, elige la plataforma **Node.js**, sube el ZIP y en *Presets* elige **Single instance**. Beanstalk ejecuta `npm start` y le pasa el puerto en `PORT`.

En esta opción la página queda en `http://`, sin HTTPS.


## Limitaciones

Cada nodo guarda sus datos en memoria. Al reiniciarse o al apagarlo desde la página, vuelve a sus existencias iniciales. No hay autenticación.
