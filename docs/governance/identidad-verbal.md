# Identidad verbal de OpoNexus

Esta guía recoge las decisiones aprobadas de Dirección que siguen vigentes. Se usa al redactar pantallas y revisar cambios. No modifica la gobernanza, el banco V6, las facultades de publicación ni el contrato comercial.

## Qué decimos

> Nos caes bien.
>
> Pero nuestra intención sigue siendo perderte como cliente.
>
> A ser posible, con plaza fija y todos los trienios por delante.

Todo el temario importa. OpoNexus ayuda a ver qué conocimientos has practicado, dónde tienes dificultades y qué conservas. No decide qué temas puedes dejar sin estudiar. Una valoración personal orienta, una sesión mide sus respuestas y el dominio exige evidencia suficiente: son tres cosas diferentes.

## Cuatro intensidades

| Intensidad | Dónde | Cómo |
| --- | --- | --- |
| 1. Humano y funcional | Acciones, navegación, ayudas breves | «Guardar mi progreso y continuar». El botón explica qué hace. |
| 2. Cercano e ingenioso | Entrenamientos, resultados, progreso, repasos | «El subrayador no ha trabajado en balde» con un resultado alto. Un guiño basta. |
| 3. Atrevido e irónico | Captación y momentos comerciales | «Por una vez, tú eres el Tribunal». Separar el gancho de las condiciones. |
| 4. Serio y preciso | Pagos, privacidad, seguridad, legal, errores críticos y texto académico | «No se pudo confirmar el pago» solo si ese es el estado observado. Explicar el siguiente paso sin bromas. |

Escribe en español natural de España, de tú y en frases cortas. Pon primero lo que el usuario necesita saber. No leas en voz alta una cifra que el indicador ya muestra ni llames «acción» o «recurso» a lo que tiene un nombre cotidiano.

El humor recae sobre los trámites, los subrayadores o el Tribunal. Nunca sobre la persona, su capacidad ni su ritmo. No sustituir «Reintentar» por un chiste ni añadir humor en cada pregunta. No retrasar una respuesta para enseñar un remate.

## Ejemplos y límites

- «Nos queda terreno por explorar» corresponde a contenido que el motor identifica como aún no evaluado, no a un tema entero sin datos suficientes.
- «Vamos a por lo que se te resiste» solo cuando hay una señal real de refuerzo. Una duda o un fallo no significan que el usuario desconozca todo el tema.
- «Diez de diez. El Tribunal empieza a tener motivos para preocuparse» exige diez aciertos de diez; no afirma dominio total ni predice una nota.
- Con un mal resultado, usa un tono más sobrio y ofrece una opción útil. «Hoy no ha salido. Empecemos por lo básico, que para eso estamos» encaja si la recomendación de empezar por lo básico es real.
- «Guardado. Aquí sí funcionan los trámites» exige confirmación del guardado. Si no se sabe qué ocurrió: «No se pudo confirmar el guardado. Vuelve a intentarlo».
- Evita «Hemos optimizado tu trayectoria» si el efecto no puede explicarse, «dominas el tema» tras un único test perfecto y «te queda poco» si no existe un dato verificable. No atribuir a Premium prestaciones gratuitas.

Las oportunidades de conversión aparecen junto a la acción que las hace relevantes, nunca durante las preguntas. Si una ventaja o una tarifa no está verificada, no se presenta como disponible para esa cuenta. Ningún texto cambia qué dispara la prueba, cuánto dura, el cupo o si hay cobro.

## Cómo sostenerlo

Para un mensaje que se reutiliza o depende de datos, deja claro su identificador, pantalla, intensidad y condición. Declara qué valores puede interpolar y de dónde salen. Un texto simple no necesita un motor. Las variantes, si aportan, son deterministas y se eligen con eventos reales. No repitas un aviso destacado tras rechazarlo; los hitos solo se celebran cuando ocurren y sin impedir el uso.

Antes de cerrar una revisión de copy, comprobar el caso normal y el que cambia el significado (sin actividad, dato desconocido, error, resultado bajo, vencimiento o cuenta no elegible). Si no hay evidencia suficiente, decirlo o no mostrar el mensaje. Mantener el lenguaje jurídico, normativo y académico sin reescrituras de marca.

En Hoy, `src/lib/today-copy.ts` aplica esta guía a las dos recomendaciones que actualmente devuelve el motor. Los casos con refuerzo, un conocimiento no evaluado y ausencia de recomendación se comprueban con `bun test src/lib/__tests__/today-copy.test.ts` y con el escenario `TODAY_EDITORIAL` del [ensayo móvil aislado](../review/eli24-personalization/README.md).
