"use client";

import { Button } from "@verasjuris/ui";
import { useId, useState } from "react";
import type { AssistantQuiz } from "../../lib/assistant-app";

/** Simulado respondido na tela. A correção aparece questão por questão. */
export function Quiz({ quiz }: { quiz: AssistantQuiz }) {
  const id = useId();
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const done = Object.keys(answers).length;
  const total = quiz.questoes.length;
  const right = quiz.questoes.filter((item, i) => answers[i] === item.correta).length;
  return (
    <section className="vj-quiz" aria-labelledby={`${id}-t`}>
      <h3 id={`${id}-t`}>{quiz.titulo}</h3>
      <progress aria-label="Questões respondidas" max={total} value={done} />
      <ol>
        {quiz.questoes.map((question, index) => {
          const chosen = answers[index];
          const answered = chosen !== undefined;
          return (
            <li key={question.enunciado}>
              <fieldset className="vj-plain" disabled={answered}>
                <legend>{question.enunciado}</legend>
                {question.alternativas.map((option, position) => {
                  const state = !answered
                    ? ""
                    : position === question.correta
                      ? " is-right"
                      : position === chosen
                        ? " is-wrong"
                        : "";
                  return (
                    <label key={option} className={`vj-quiz-option${state}`}>
                      <input
                        type="radio"
                        name={`${id}-${index}`}
                        checked={chosen === position}
                        onChange={() => setAnswers((now) => ({ ...now, [index]: position }))}
                      />
                      <span>
                        {option}
                        {state === " is-right" ? <strong> Certa</strong> : null}
                        {state === " is-wrong" ? <strong> Sua resposta</strong> : null}
                      </span>
                    </label>
                  );
                })}
              </fieldset>
              {answered ? <p role="status">{question.explicacao}</p> : null}
            </li>
          );
        })}
      </ol>
      {done === total ? (
        <div className="vj-inline-actions" role="status">
          <strong>
            Você acertou {right} de {total}.
          </strong>
          <Button variant="secondary" onClick={() => setAnswers({})}>
            Refazer
          </Button>
        </div>
      ) : null}
    </section>
  );
}
