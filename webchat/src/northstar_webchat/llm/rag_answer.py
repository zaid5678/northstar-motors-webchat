"""RAG-based answer generation for FAQ questions."""

from __future__ import annotations

from ..rag.store import retrieve_faq, format_faq_context
from .types import LLMClient, LLMUnavailable, Message, InterpretationSource
from .interpret import _safe


FAQ_ANSWER_SYSTEM = """You answer a customer's question using the provided FAQ context.
Only use information from the FAQ context. If the context doesn't answer the question, say you don't have that information.
Be concise and helpful. Use a friendly, professional tone.
Never make up information, prices, or promises.
If the customer needs to take action (book, call, visit website), guide them to the right button or link."""


async def answer_with_rag(
    llm: LLMClient,
    question: str,
    *,
    top_k: int = 3,
) -> str | None:
    """Retrieve relevant FAQ entries and generate an answer using the LLM."""
    results = retrieve_faq(question, top_k=top_k)
    if not results:
        return None

    context = format_faq_context(results)
    messages = [
        Message("system", FAQ_ANSWER_SYSTEM),
        Message("user", f"{context}\n\nCustomer question: {question}"),
    ]

    try:
        answer = await llm.complete(messages, max_tokens=300)
        return answer.strip() if answer else None
    except LLMUnavailable:
        # Fall back to showing the best matching FAQ directly
        best_entry, _ = results[0]
        return best_entry.answer


async def answer_with_rag_or_fallback(
    llm: LLMClient,
    question: str,
    *,
    top_k: int = 3,
) -> tuple[str, InterpretationSource]:
    """Try RAG answer, fall back to template if LLM unavailable."""
    answer = await answer_with_rag(llm, question, top_k=top_k)
    if answer:
        return answer, InterpretationSource.MODEL
    # No RAG match or LLM failed - caller should handle with buttons/template
    return "", InterpretationSource.FALLBACK