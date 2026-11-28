function findNearest(direction) {
  if (!currentFocus || !focusables.length) {
    refreshFocusables();
    return focusables[0] || null;
  }

  const current = getRect(currentFocus);
  let best = null;
  let bestScore = Infinity;

  for (const el of focusables) {
    if (el === currentFocus) continue;
    const rect = getRect(el);
    let valid = false;
    let primary = 0;
    let secondary = 0;

    // Tolerância de alinhamento (para considerar que estão na mesma linha/coluna)
    const isSameRow = (current.bottom > rect.top + 20) && (current.top < rect.bottom - 20);
    const isSameCol = (current.right > rect.left + 20) && (current.left < rect.right - 20);

    if (direction === "left") {
      // Só aceita se estiver na mesma linha (isSameRow)
      valid = rect.right <= current.left + 12 && isSameRow;
      primary = current.x - rect.x;
      secondary = Math.abs(rect.y - current.y);
    } 
    else if (direction === "right") {
      // Só aceita se estiver na mesma linha (isSameRow)
      valid = rect.left >= current.right - 12 && isSameRow;
      primary = rect.x - current.x;
      secondary = Math.abs(rect.y - current.y);
    } 
    else if (direction === "up") {
      valid = rect.bottom <= current.top + 12;
      primary = current.y - rect.y;
      secondary = Math.abs(rect.x - current.x);
      if (valid && isSameCol) secondary *= 0.3;
    } 
    else if (direction === "down") {
      valid = rect.top >= current.bottom - 12;
      primary = rect.y - current.y;
      secondary = Math.abs(rect.x - current.x);
      if (valid && isSameCol) secondary *= 0.3;
    }

    if (!valid || primary < 0) continue;
    const score = primary + secondary * 2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  // Se achou alguém válido na direção, vai pra ele
  if (best) return best;
  
  // Se não achou NINGUÉM, e a direção foi cima/baixo, usa o sequencial (para não travar em grids).
  // Mas se a direção for esquerda/direita, retorna NULL (o foco NÃO SE MEXE).
  if (direction === "up" || direction === "down") {
    return moveSequential(direction);
  }
  
  return null; 
}
