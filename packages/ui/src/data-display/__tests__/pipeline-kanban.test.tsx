import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import axe from "axe-core";
import { PipelineKanban, KanbanColumn } from "../pipeline-kanban";

describe("PipelineKanban", () => {
  const columns: KanbanColumn[] = [
    {
      id: "screened",
      title: "Screened (90%+ ATS)",
      tone: "emerald",
      items: [
        { id: "c1", title: "Aarav Sharma", subtitle: "Senior Fullstack", score: 94 },
      ],
    },
    {
      id: "interview",
      title: "Technical Round",
      tone: "indigo",
      items: [],
    },
  ];

  it("renders columns and card items", () => {
    const handleCardClick = vi.fn();
    render(<PipelineKanban columns={columns} onCardClick={handleCardClick} />);

    expect(screen.getByText("Screened (90%+ ATS)")).toBeInTheDocument();
    expect(screen.getByText("Aarav Sharma")).toBeInTheDocument();
    expect(screen.getByText("94%")).toBeInTheDocument();

    fireEvent.click(screen.getByText("Aarav Sharma"));
    expect(handleCardClick).toHaveBeenCalledWith(
      expect.objectContaining({ id: "c1" }),
      "screened"
    );
  });

  it("renders cards as plain content without a click handler", () => {
    render(<PipelineKanban columns={columns} />);
    expect(screen.queryAllByRole("button", { name: /Aarav Sharma/ })).toHaveLength(0);
    const card = screen.getByText("Aarav Sharma").closest("div[class*='rounded-lg']");
    expect(card).not.toHaveAttribute("tabindex");
  });

  it("activates a clickable card with Enter and Space", () => {
    const handleCardClick = vi.fn();
    render(<PipelineKanban columns={columns} onCardClick={handleCardClick} />);
    const card = screen.getByRole("button", { name: /Aarav Sharma/ });
    fireEvent.keyDown(card, { key: "Enter" });
    fireEvent.keyDown(card, { key: " " });
    fireEvent.keyDown(card, { key: "a" });
    expect(handleCardClick).toHaveBeenCalledTimes(2);
  });

  it("properly renders explicit column count and custom scoreLabel", () => {
    const customCols: KanbanColumn[] = [
      {
        id: "active",
        title: "In Review",
        count: 42,
        items: [
          {
            id: "t1",
            title: "Security Audit Task",
            scoreLabel: "High",
            tag: "P0",
          },
        ],
      },
    ];

    render(<PipelineKanban columns={customCols} />);

    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText("High")).toBeInTheDocument();
    expect(screen.getByText("P0")).toBeInTheDocument();
  });

  it("renders custom empty message when column has no items", () => {
    const emptyCol: KanbanColumn[] = [
      {
        id: "done",
        title: "Completed",
        items: [],
        emptyMessage: "No tasks finished yet",
      },
    ];

    render(<PipelineKanban columns={emptyCol} />);

    expect(screen.getByText("No tasks finished yet")).toBeInTheDocument();
  });
  it("passes axe with and without interactive cards", async () => {
    const plain = render(<PipelineKanban columns={columns} />);
    expect((await axe.run(plain.container)).violations).toEqual([]);
    plain.unmount();

    const interactive = render(
      <PipelineKanban columns={columns} onCardClick={vi.fn()} onAddCard={vi.fn()} />
    );
    expect((await axe.run(interactive.container)).violations).toEqual([]);
  });

  it("keeps headings out of clickable cards", () => {
    render(<PipelineKanban columns={columns} onCardClick={vi.fn()} />);
    const card = screen.getByRole("button", { name: /Aarav Sharma/ });
    expect(card.querySelector("h1, h2, h3, h4, h5, h6")).toBeNull();
    expect(screen.queryAllByRole("heading")).toHaveLength(0);
  });

  it("gives the Add button a 44px touch target and a forced-colors-safe focus ring", () => {
    const onAddCard = vi.fn();
    render(<PipelineKanban columns={columns} onAddCard={onAddCard} onCardClick={vi.fn()} />);
    const add = screen.getByRole("button", { name: "Add item to Technical Round" });
    expect(add.className).toContain("min-h-11");
    expect(add.className).toContain("min-w-11");
    expect(add.className).toContain("focus-visible:outline-transparent");
    expect(add.className).not.toMatch(/(^|\s)(focus:|focus-visible:)?outline-none/);
    fireEvent.click(add);
    expect(onAddCard).toHaveBeenCalledWith("interview");

    const card = screen.getByRole("button", { name: /Aarav Sharma/ });
    expect(card.className).toContain("focus-visible:outline-transparent");
    expect(card.className).not.toMatch(/(^|\s)(focus:|focus-visible:)?outline-none/);
  });

  it("uses theme tokens instead of raw slate and indigo colours", () => {
    const { container } = render(
      <PipelineKanban columns={columns} onCardClick={vi.fn()} onAddCard={vi.fn()} />
    );
    expect(container.innerHTML).not.toMatch(/\b(?:text|bg|border)-(?:slate|indigo)-/);
    expect(screen.getByText("No items").className).toContain("text-muted-foreground");
  });

  it("accepts explicit undefined for optional props under exactOptionalPropertyTypes", () => {
    render(
      <PipelineKanban
        columns={[{ id: "x", title: "X", tone: undefined, count: undefined, items: [{ id: "i", title: "I", subtitle: undefined }] }]}
        onCardClick={undefined}
        onAddCard={undefined}
        emptyMessage={undefined}
      />
    );
    expect(screen.getByText("I")).toBeInTheDocument();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});
